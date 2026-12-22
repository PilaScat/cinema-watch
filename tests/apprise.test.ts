import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApprise, runProcess, type AppriseRunner, type ProcessCall, type ProcessResult } from "../src/apprise.js";
import { copy } from "../src/copy.js";
import { fakeBotToken } from "./support/tokens.js";

const TOKEN = fakeBotToken(123456789, "k");
const TELEGRAM = `tgram://${TOKEN}/4242`;
const SENT: ProcessResult = { code: 0, output: "" };
const PNG = new Uint8Array([137, 80, 78, 71]);

function warning(text: string): string {
  return `2026-12-22 11:27:38,684 - WARNING - ${text}\n`;
}

function failing(code: number | null, output = ""): AppriseRunner {
  return () => Promise.resolve({ code, output });
}

function hasPictures(call: ProcessCall): boolean {
  return call.args.includes("-a");
}

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "cinema-watch-apprise-"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true, force: true });
});

function recorder(answer: (call: ProcessCall) => ProcessResult = () => SENT) {
  const calls: ProcessCall[] = [];
  const run: AppriseRunner = (call) => {
    calls.push(call);
    return Promise.resolve(answer(call));
  };
  return { calls, apprise: createApprise({ run, temporaryFolder: folder }) };
}

describe("deliver", () => {
  it("sends the text to every address, one process each", async () => {
    const { calls, apprise } = recorder();
    const results = await apprise.deliver([TELEGRAM, "ntfy://topic"], { text: "<b>Dune</b>\n21:00", pictures: [] });

    expect(results).toEqual([
      { address: TELEGRAM, error: null, pictureError: null },
      { address: "ntfy://topic", error: null, pictureError: null },
    ]);
    expect(calls.map((call) => call.stdin)).toEqual(["<b>Dune</b>\n21:00", "<b>Dune</b><br>21:00"]);
    expect(calls[0]?.args).toEqual(["-i", "html", "-v", "-SM", "memory", "-SL", "60"]);
  });

  it("sends Telegram its own text when there is one", async () => {
    const { calls, apprise } = recorder();
    await apprise.deliver([TELEGRAM, "ntfy://topic"], { text: "plain", telegramText: "with links", pictures: [] });

    expect(calls.map((call) => call.stdin)).toEqual(["with links", "plain"]);
  });

  it("keeps the address out of the arguments and the secrets of the app out of the environment", async () => {
    vi.stubEnv("UI_PASSWORD", "hunter22");
    vi.stubEnv("TELEGRAM_TOKEN", TOKEN);
    const { calls, apprise } = recorder();
    await apprise.deliver([TELEGRAM], { text: "x", pictures: [PNG] });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.args.join(" ")).not.toContain(TOKEN);
      expect(Object.keys(call.env).sort()).toEqual(["APPRISE_URLS", "HOME", "LANG", "PATH"]);
      expect(call.env["APPRISE_URLS"]).toBe(`${TELEGRAM}?overflow=split&cto=10&rto=30&retry=2&wait=10&album=yes&detect=no`);
      expect(call.env["HOME"]).toBe(tmpdir());
      expect(call.env["PATH"]).toBe(process.env["PATH"]);
      expect(call.env["LANG"]).toBe("C.UTF-8");
    }
  });

  it("sends the seat maps after the text, without repeating it, and then removes them", async () => {
    const seen: Array<{ stdin: string; pictures: number[][] }> = [];
    let paths: string[] = [];
    const run: AppriseRunner = async (call) => {
      paths = call.args.flatMap((arg, index) => (call.args[index - 1] === "-a" ? [arg] : []));
      seen.push({ stdin: call.stdin, pictures: await Promise.all(paths.map(async (path) => [...(await readFile(path))])) });
      return SENT;
    };
    await createApprise({ run, temporaryFolder: folder }).deliver([TELEGRAM], { text: "text", pictures: [PNG, new Uint8Array([1])] });

    expect(seen).toEqual([
      { stdin: "text", pictures: [] },
      { stdin: "", pictures: [[...PNG], [1]] },
    ]);
    expect(paths.map((path) => path.split(/[\\/]/).pop())).toEqual(["hall-1.png", "hall-2.png"]);
    expect(await readdir(folder)).toEqual([]);
  });

  it("writes nothing to disk without seat maps", async () => {
    const seen: string[][] = [];
    const run: AppriseRunner = async () => {
      seen.push(await readdir(folder));
      return SENT;
    };
    await createApprise({ run, temporaryFolder: folder }).deliver(["ntfy://topic"], { text: "x", pictures: [] });

    expect(seen).toEqual([[]]);
  });

  it.skipIf(process.platform === "win32")("lets nobody else read the seat maps", async () => {
    const modes: number[] = [];
    const run: AppriseRunner = async (call) => {
      if (hasPictures(call)) modes.push((await stat(call.args.at(-1) ?? "")).mode & 0o777);
      return SENT;
    };
    await createApprise({ run, temporaryFolder: folder }).deliver(["ntfy://topic"], { text: "x", pictures: [PNG] });

    expect(modes).toEqual([0o600]);
  });

  it("sends the text and leaves nothing behind when a seat map cannot be written", async () => {
    const { calls, apprise } = recorder();
    const unwritable = {} as Uint8Array;
    const results = await apprise.deliver(["ntfy://topic"], { text: "x", pictures: [unwritable] });

    expect(calls).toHaveLength(1);
    expect(results).toEqual([{ address: "ntfy://topic", error: null, pictureError: copy.errors.picturesNotSaved }]);
    expect(await readdir(folder)).toEqual([]);
  });

  it("counts the text as sent when only the seat maps are refused", async () => {
    const { apprise } = recorder((call) => (hasPictures(call) ? { code: 1, output: warning("attachments not supported") } : SENT));
    expect(await apprise.deliver(["gotify://host/token"], { text: "x", pictures: [PNG] })).toEqual([{ address: "gotify://host/token", error: null, pictureError: "attachments not supported" }]);
  });

  it("does not send the seat maps where the text did not arrive", async () => {
    const { calls, apprise } = recorder(() => ({ code: 1, output: "" }));
    const [result] = await apprise.deliver(["ntfy://topic"], { text: "x", pictures: [PNG] });

    expect(calls).toHaveLength(1);
    expect(result).toEqual({ address: "ntfy://topic", error: copy.errors.sendUnknown, pictureError: null });
    expect(await readdir(folder)).toEqual([]);
  });

  it("sends the text even when the seat maps cannot be saved", async () => {
    const calls: ProcessCall[] = [];
    const run: AppriseRunner = (call) => {
      calls.push(call);
      return Promise.resolve(SENT);
    };
    const results = await createApprise({ run, temporaryFolder: join(folder, "missing") }).deliver(["ntfy://topic"], { text: "x", pictures: [PNG] });

    expect(calls).toHaveLength(1);
    expect(results).toEqual([{ address: "ntfy://topic", error: null, pictureError: copy.errors.picturesNotSaved }]);
  });

  it("runs at most four processes at once and keeps the order of the addresses", async () => {
    let running = 0;
    let peak = 0;
    const run: AppriseRunner = async (call) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, call.env["APPRISE_URLS"]?.startsWith("ntfy://t0") === true ? 30 : 5));
      running -= 1;
      return SENT;
    };
    const addresses = Array.from({ length: 10 }, (_item, index) => `ntfy://t${index}`);
    const results = await createApprise({ run }).deliver(addresses, { text: "x", pictures: [] });

    expect(peak).toBe(4);
    expect(results.map((result) => result.address)).toEqual(addresses);
  });

  it("does nothing without addresses", async () => {
    const { calls, apprise } = recorder();
    expect(await apprise.deliver([], { text: "x", pictures: [PNG] })).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("reasons", () => {
  async function reason(run: AppriseRunner, address = "json://host.lan/SecretPath"): Promise<string | null | undefined> {
    return (await createApprise({ run }).deliver([address], { text: "x", pictures: [] }))[0]?.error;
  }

  it("reports the last warning", async () => {
    expect(await reason(failing(1, `${warning("first")}noise\n${warning("Bad Request, error=400.")}`))).toBe("Bad Request, error=400.");
  });

  it("reads the warnings with Windows line endings too", async () => {
    expect(await reason(failing(1, warning("refused").replaceAll("\n", "\r\n")))).toBe("refused");
  });

  it("hides every piece of the address", async () => {
    const said = await reason(failing(1, warning(`Failed to reach host.lan with SecretPath, secretpath and json://host.lan/SecretPath`)));
    expect(said).toBe("Failed to reach *** with ***, *** and ***");
  });

  it("hides a decoded password", async () => {
    expect(await reason(failing(1, warning("login p@ss/word refused")), "ntfys://user:p%40ss%2Fword@host/topic")).toBe("login *** refused");
  });

  it("cuts a very long reason", async () => {
    expect(await reason(failing(1, warning("y".repeat(1000))))).toHaveLength(300);
  });

  it("never repeats an error line, which holds the address", async () => {
    const output = `2026-12-22 11:27:47,857 - ERROR - Unparseable URL json://host.lan/SecretPath\nYou must specify at least one service URL\n`;
    expect(await reason(failing(1, output))).toBe(copy.errors.addressInvalid);
  });

  it("has a word for a failure without a reason", async () => {
    expect(await reason(failing(1, "2026-12-22 11:27:47,857 - ERROR - something else"))).toBe(copy.errors.sendUnknown);
  });

  it.each([5, null])("reports the time limit with exit code %s, even after a warning", async (code) => {
    expect(await reason(failing(code, warning("retrying")))).toBe(copy.errors.sendTimeout);
  });

  it("says when Apprise is not there", async () => {
    expect(await reason(() => Promise.reject(new Error("spawn apprise ENOENT")))).toBe(copy.errors.appriseMissing);
  });
});

describe("check", () => {
  const checkWith = (run: AppriseRunner) => createApprise({ run }).check(["tgram://x/1"]);

  it("looks at each address without sending anything", async () => {
    const { calls, apprise } = recorder();

    expect(await apprise.check(["ntfy://topic", "ntfy://other"])).toEqual(["valid", "valid"]);
    expect(calls.map((call) => call.args.includes("-d"))).toEqual([true, true]);
    expect(calls.map((call) => call.env["APPRISE_URLS"]?.split("?")[0])).toEqual(["ntfy://topic", "ntfy://other"]);
  });

  it("tells an address Apprise does not know from Apprise not answering", async () => {
    expect(await checkWith(failing(3))).toEqual(["unknown"]);
    expect(await checkWith(failing(null))).toEqual(["unavailable"]);
    expect(await checkWith(() => Promise.reject(new Error("spawn apprise ENOENT")))).toEqual(["unavailable"]);
  });
});

describe("runProcess", () => {
  const env = { ...(process.env as Record<string, string>), MARK: "seen" };

  it("passes the input and the environment and collects both outputs", async () => {
    const script = `process.stdin.on("data", (d) => process.stdout.write("in " + d)).on("end", () => { process.stderr.write(" env " + process.env.MARK); process.exitCode = 4; })`;
    const { code, output } = await runProcess(process.execPath, { args: ["-e", script], env, stdin: "body" }, 10_000);
    expect(code).toBe(4);
    expect(output).toContain("in body");
    expect(output).toContain("env seen");
  });

  it("stops a process that takes too long", async () => {
    const started = Date.now();
    expect(await runProcess(process.execPath, { args: ["-e", "setInterval(() => undefined, 1000)"], env, stdin: "" }, 400)).toEqual({ code: null, output: "" });
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("keeps only the end of a very long output", async () => {
    const { output } = await runProcess(process.execPath, { args: ["-e", `process.stdout.write("a".repeat(200000) + "end")`], env, stdin: "" }, 10_000);
    expect(output).toHaveLength(64 * 1024);
    expect(output.endsWith("end")).toBe(true);
  });

  it("survives a process that does not read its input", async () => {
    expect((await runProcess(process.execPath, { args: ["-e", "process.exit(0)"], env, stdin: "x".repeat(5_000_000) }, 10_000)).code).toBe(0);
  });

  it("rejects when the command does not exist", async () => {
    const missing = join(folder, "no-such-command");
    expect(existsSync(missing)).toBe(false);
    await expect(runProcess(missing, { args: [], env, stdin: "" }, 1000)).rejects.toThrow("ENOENT");
  });
});
