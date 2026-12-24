import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addressId } from "../src/apprise-address.js";
import { createHunt, issueLines } from "../src/config.js";
import { copy } from "../src/copy.js";
import { NO_EDITS } from "../src/destinations.js";
import { createHarness, PRIMARY, type Harness } from "./support/harness.js";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

describe("watcher services for the web UI", () => {
  it("saves a valid configuration and refuses an invalid one with the field errors", async () => {
    const config = await harness.seed();
    const watcher = await harness.watcher();
    const renamed = structuredClone(config);
    const hunt = renamed.hunts[0];
    if (hunt) hunt.name = "Dune a Verona";
    const broken = structuredClone(config);
    broken.settings.albumSize = 0;

    const saved = await watcher.saveConfig(renamed);
    const refused = await watcher.saveConfig(broken);

    expect(saved).toEqual({ ok: true, config: renamed });
    expect(refused.ok).toBe(false);
    expect(refused.ok ? [] : issueLines(refused.issues, copy.validation)).toContain("settings.albumSize: intero da 1 a 10");
    expect(watcher.config().hunts[0]?.name).toBe("Dune a Verona");
  });

  it("exports without the addresses and imports keeping the current ones", async () => {
    const config = await harness.seed();
    const watcher = await harness.watcher();
    const exported = watcher.exportConfig({ credentials: false });
    const changed = JSON.parse(exported) as typeof config;
    changed.settings.albumSize = 5;

    const imported = await watcher.importConfig(JSON.stringify(changed));

    expect(JSON.parse(exported).settings.notifications).toEqual([]);
    expect(imported.ok).toBe(true);
    expect(watcher.config().settings.albumSize).toBe(5);
    expect(watcher.config().settings.notifications).toEqual(config.settings.notifications);
  });

  it("sends the test message to the chosen destination only", async () => {
    await harness.seed((config) => {
      config.settings.notifications = ["ntfy://my-topic", PRIMARY];
    });
    const watcher = await harness.watcher();

    const result = await watcher.sendTest(addressId(PRIMARY));

    expect(result.ok).toBe(true);
    expect(harness.world.sent.map((call) => call.address)).toEqual([PRIMARY]);
    expect(harness.world.sent[0]?.text).toContain("Prova di cinema-watch");
  });

  it("writes the public URL in the test message, as a word to tap only on Telegram", async () => {
    await harness.seed((config) => {
      config.settings.publicUrl = "https://cw.example/?a=1&b=2";
      config.settings.notifications = [PRIMARY, "ntfy://my-topic"];
    });

    const watcher = await harness.watcher();
    await watcher.sendTest(addressId(PRIMARY));
    await watcher.sendTest(addressId("ntfy://my-topic"));

    const textFor = (address: string): string => harness.world.sent.find((message) => message.address === address)?.text ?? "";
    expect(textFor(PRIMARY)).toMatch(/\n\n<a href="https:\/\/cw\.example\/\?a=1&amp;b=2">Apri cinema-watch<\/a>$/);
    expect(textFor("ntfy://my-topic")).toMatch(/Apri cinema-watch: https:\/\/cw\.example\/\?a=1&amp;b=2$/);
  });

  it("says why the test failed, with the name and without the address", async () => {
    await harness.seed((config) => {
      config.settings.notifications = [PRIMARY, "ntfy://my-topic"];
    });
    harness.world.refuse("ntfy://my-topic");

    const result = await (await harness.watcher()).sendTest(addressId("ntfy://my-topic"));

    expect(result).toEqual({ ok: false, problems: ["ntfy: Failed to send to ***: refused"] });
    expect(harness.world.sent).toEqual([]);
  });

  it("tests a destination of a hunt and one from the environment too", async () => {
    await harness.seed((config) => {
      config.settings.notifications = [];
      if (config.hunts[0]) config.hunts[0].extraNotifications = ["ntfy://friends"];
    });
    const watcher = await harness.watcher({ env: { APPRISE_URLS: "ntfy://my-topic" } });

    await watcher.sendTest(addressId("ntfy://friends"));
    await watcher.sendTest(addressId("ntfy://my-topic"));

    expect(harness.world.sent.map((call) => call.address)).toEqual(["ntfy://friends", "ntfy://my-topic"]);
  });

  it("counts the destinations of the environment among the names, and saves none when nothing was chosen", async () => {
    const friends = "ntfy://friends";
    const config = await harness.seed((draft) => {
      draft.settings.notifications = [];
      if (draft.hunts[0]) draft.hunts[0].extraNotifications = [friends];
    });
    const watcher = await harness.watcher({ env: { APPRISE_URLS: "ntfy://my-topic" } });
    const nameOf = () => watcher.destinationViews(["ntfy://my-topic", friends]).map((view) => view.name);

    await watcher.saveConfig(config, { ...NO_EDITS, names: { [addressId(friends)]: "ntfy 2" } });
    const unchanged = existsSync(join(harness.dataDir, "destinations.json"));
    await watcher.saveConfig(config, { ...NO_EDITS, names: { [addressId(friends)]: "ntfy" } });

    expect(unchanged).toBe(false);
    expect(nameOf()).toEqual(["ntfy", "ntfy 2"]);
  });

  it("keeps the names of the others when a destination is deleted", async () => {
    const other = PRIMARY.replace("4242", "5353");
    const config = await harness.seed((draft) => {
      if (draft.hunts[0]) draft.hunts[0].extraNotifications = [other];
    });
    const watcher = await harness.watcher();

    await watcher.saveConfig({ ...config, settings: { ...config.settings, notifications: [] } });

    expect(watcher.destinationViews([other]).map((view) => view.name)).toEqual(["Telegram 2"]);
  });

  it("does not test a destination that is not there", async () => {
    await harness.seed();

    expect(await (await harness.watcher()).sendTest(addressId("ntfy://gone"))).toEqual({ ok: false, problems: ["Nessuna destinazione"] });
  });

  it("asks Apprise about the new addresses only and refuses the ones it does not know", async () => {
    const config = await harness.seed();
    const checked: string[] = [];
    const known = harness.world.apprise;
    harness.world.apprise = (call) => {
      if (call.args.includes("-d")) checked.push(call.env["APPRISE_URLS"]?.split("?")[0] ?? "");
      return known(call);
    };
    const watcher = await harness.watcher();
    const next = structuredClone(config);
    next.settings.notifications.push("ntfy://new");
    const wrong = structuredClone(next);
    const hunt = wrong.hunts[0];
    if (hunt) hunt.extraNotifications = ["ntfy://new", "unknown://x"];

    const saved = await watcher.saveConfig(next);
    const refused = await watcher.saveConfig(wrong);

    expect(saved.ok).toBe(true);
    expect(refused).toEqual({ ok: false, issues: [{ path: "hunts[0].extraNotifications[1]", message: "addressUnknown" }] });
    expect(checked).toEqual(["ntfy://new", "unknown://x"]);
    expect(watcher.config().hunts[0]?.extraNotifications).toEqual([]);
  });

  it("says when Apprise cannot check an address", async () => {
    const config = await harness.seed();
    harness.world.apprise = () => Promise.reject(new Error("spawn apprise ENOENT"));
    const watcher = await harness.watcher();

    const refused = await watcher.saveConfig({ ...config, settings: { ...config.settings, notifications: ["ntfy://new"] } });

    expect(refused.ok ? [] : issueLines(refused.issues, copy.validation)).toEqual(["settings.notifications[0]: Apprise non risponde, indirizzo non controllato"]);
  });

  it("lists the cinemas and reads the whole programming of one", async () => {
    await harness.seed();
    const watcher = await harness.watcher();
    harness.world.setProgramming("uci-cinemas-verona", "2026-12-15", { data: [] });

    const theatres = await watcher.services.theatres();
    const again = await watcher.services.theatres();

    expect(theatres.find((theatre) => theatre.slug === "uci-cinemas-verona")?.name).toBe("UCI Cinemas Verona");
    expect(again).toEqual(theatres);
    expect(harness.world.requests.filter((request) => request.endsWith("/api/theatres"))).toHaveLength(1);
  });

  it("shows the hall of a showing with the good zone of a hunt, or the default one", async () => {
    const config = await harness.seed();
    const watcher = await harness.watcher();

    const withHunt = await watcher.services.hall("5116-575978", config.hunts[0]?.id);
    const withDefault = await watcher.services.hall("5116-575978");

    expect(withHunt.performance.screenName).toBe("SALA 1 IMAX");
    expect(withHunt.analysis.free).toBe(44);
    expect(withHunt.analysis.freeInZone).toBe(0);
    expect(withDefault.rule.zone).toEqual(config.settings.defaultZone);
  });

  it("sends the current situation of a hunt on request without touching its state", async () => {
    const config = await harness.seed();
    const huntId = config.hunts[0]?.id ?? "";
    const watcher = await harness.watcher();
    await watcher.tick();
    harness.world.sent.length = 0;
    const before = JSON.stringify(watcher.state());

    const result = await watcher.sendSnapshot(huntId);

    expect(result).toBe(true);
    expect(harness.world.sent.map((call) => call.pictures)).toEqual([0, 1]);
    expect(JSON.stringify(watcher.state())).toBe(before);
  });

  it("adds a hunt through saveConfig and runs it on the next round", async () => {
    const config = await harness.seed((draft) => {
      draft.hunts = [];
    });
    const watcher = await harness.watcher();
    const next = structuredClone(config);
    next.hunts.push(
      createHunt(
        { name: "Dune", theatres: ["uci-cinemas-verona"], movie: { kind: "slug", slugs: ["dune-parte-tre"] }, formats: ["IMAX"], window: { kind: "fixed", from: "2026-12-15", to: "2026-12-16" } },
        next.settings,
        () => 0.3,
      ),
    );

    await watcher.saveConfig(next);
    await watcher.tick();

    expect(harness.world.sent.map((call) => call.pictures)).toEqual([0, 1]);
  });
});
