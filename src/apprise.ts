import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isTelegram, secretsOf, withDefaults } from "./apprise-address.js";
import { copy } from "./copy.js";
import { redact } from "./log.js";

const COMMAND = "apprise";
const SERVICE_LIMIT_SECONDS = 60;
const PROCESS_LIMIT_MS = 70_000;
const MAX_PROCESSES = 4;
const MAX_OUTPUT_LENGTH = 64 * 1024;
const MAX_REASON_LENGTH = 300;
const EXIT_SENT = 0;
const EXIT_TIMEOUT = 5;
const WARNING_LINE = /^\S+ \S+ - WARNING - (.+)$/;
const UNPARSEABLE = / - ERROR - Unparseable /;

const SEND_ARGS = ["-i", "html", "-v", "-SM", "memory", "-SL", String(SERVICE_LIMIT_SECONDS)];
const CHECK_ARGS = ["-d", "-b", "check", "-SM", "memory"];

export interface ProcessCall {
  args: string[];
  env: Record<string, string>;
  stdin: string;
}

export interface ProcessResult {
  code: number | null;
  output: string;
}

export type AppriseRunner = (call: ProcessCall) => Promise<ProcessResult>;

export interface AppriseMessage {
  text: string;
  telegramText?: string;
  pictures: Uint8Array[];
}

export interface AppriseResult {
  address: string;
  error: string | null;
  pictureError: string | null;
}

export type AddressCheck = "valid" | "unknown" | "unavailable";

export interface Apprise {
  deliver(addresses: string[], message: AppriseMessage): Promise<AppriseResult[]>;
  check(addresses: string[]): Promise<AddressCheck[]>;
}

export function runProcess(command: string, call: ProcessCall, limitMs: number): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, call.args, { env: call.env, timeout: limitMs, killSignal: "SIGKILL", windowsHide: true });
    let output = "";
    const collect = (chunk: string): void => {
      output = (output + chunk).slice(-MAX_OUTPUT_LENGTH);
    };
    child.stdout.setEncoding("utf8").on("data", collect);
    child.stderr.setEncoding("utf8").on("data", collect);
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code, output });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(call.stdin);
  });
}

function environment(address: string): Record<string, string> {
  return { PATH: process.env["PATH"] ?? "", HOME: tmpdir(), LANG: "C.UTF-8", APPRISE_URLS: withDefaults(address) };
}

function failureOf({ code, output }: ProcessResult, address: string): string | null {
  if (code === EXIT_SENT) return null;
  if (code === null || code === EXIT_TIMEOUT) return copy.errors.sendTimeout;
  const reason = output
    .split("\n")
    .flatMap((line) => WARNING_LINE.exec(line.trim())?.[1] ?? [])
    .at(-1);
  if (reason !== undefined) return redact(reason, secretsOf(address)).slice(0, MAX_REASON_LENGTH);
  return UNPARSEABLE.test(output) ? copy.errors.addressInvalid : copy.errors.sendUnknown;
}

async function inParallel<T, R>(items: T[], limit: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Map<number, R>();
  const pending = items.entries();
  const work = async (): Promise<void> => {
    for (const [index, item] of pending) results.set(index, await job(item));
  };
  await Promise.all(Array.from({ length: limit }, work));
  return items.flatMap((_item, index) => results.get(index) ?? []);
}

interface SavedPictures {
  paths: string[] | null;
  remove(): Promise<void>;
}

async function savePictures(pictures: Uint8Array[], parent: string): Promise<SavedPictures> {
  if (pictures.length === 0) return { paths: [], remove: () => Promise.resolve() };
  let folder: string;
  try {
    folder = await mkdtemp(join(parent, "cinema-watch-halls-"));
  } catch {
    return { paths: null, remove: () => Promise.resolve() };
  }
  const remove = () => rm(folder, { recursive: true, force: true });
  try {
    const save = async (picture: Uint8Array, index: number): Promise<string> => {
      const path = join(folder, `hall-${index + 1}.png`);
      await writeFile(path, picture, { flag: "wx", mode: 0o600 });
      return path;
    };
    return { paths: await Promise.all(pictures.map(save)), remove };
  } catch {
    return { paths: null, remove };
  }
}

export function createApprise(options: { run?: AppriseRunner; temporaryFolder?: string } = {}): Apprise {
  const run = options.run ?? ((call) => runProcess(COMMAND, call, PROCESS_LIMIT_MS));

  async function attempt(address: string, args: string[], stdin: string): Promise<string | null> {
    try {
      return failureOf(await run({ args, env: environment(address), stdin }), address);
    } catch {
      return copy.errors.appriseMissing;
    }
  }

  async function sendTo(address: string, message: AppriseMessage, picturePaths: string[] | null): Promise<AppriseResult> {
    const text = isTelegram(address) ? (message.telegramText ?? message.text) : message.text.replaceAll("\n", "<br>");
    const error = await attempt(address, SEND_ARGS, text);
    if (error !== null || picturePaths?.length === 0) return { address, error, pictureError: null };
    if (picturePaths === null) return { address, error, pictureError: copy.errors.picturesNotSaved };
    const pictureError = await attempt(address, [...SEND_ARGS, ...picturePaths.flatMap((path) => ["-a", path])], "");
    return { address, error, pictureError };
  }

  async function deliver(addresses: string[], message: AppriseMessage): Promise<AppriseResult[]> {
    const saved = await savePictures(message.pictures, options.temporaryFolder ?? tmpdir());
    try {
      return await inParallel(addresses, MAX_PROCESSES, (address) => sendTo(address, message, saved.paths));
    } finally {
      await saved.remove();
    }
  }

  async function checkOne(address: string): Promise<AddressCheck> {
    try {
      const { code } = await run({ args: CHECK_ARGS, env: environment(address), stdin: "" });
      if (code === null) return "unavailable";
      return code === EXIT_SENT ? "valid" : "unknown";
    } catch {
      return "unavailable";
    }
  }

  return { deliver, check: (addresses) => inParallel(addresses, MAX_PROCESSES, checkOne) };
}
