import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NO_EDITS } from "../src/destinations.js";
import type { Config } from "../src/model.js";
import { createHarness, MINUTE, PRIMARY, type Harness } from "./support/harness.js";

const SHOWING = "/showings/5116-575978";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

const phone = () => harness.world.phone;
const file = () => readFile(join(harness.dataDir, "destinations.json"), "utf8");
const titles = () => phone().received.map(({ message }) => message.title);

async function withPhone(mutate: (config: Config) => void = () => undefined) {
  const config = await harness.seed((draft) => {
    draft.settings.notifications = [];
    mutate(draft);
  });
  const watcher = await harness.watcher();
  await watcher.devices.add({ name: "Phone", subscription: phone().subscription() });
  return { watcher, config, huntId: config.hunts[0]?.id ?? "" };
}

type Watcher = Awaited<ReturnType<typeof withPhone>>["watcher"];

async function nextRound(watcher: Watcher): Promise<void> {
  harness.advance(6 * MINUTE);
  await watcher.tick();
}

describe("a phone as the only destination", () => {
  it("receives the alert of a round once, with the name of the hunt and the showing to open", async () => {
    const { watcher, huntId } = await withPhone();
    await watcher.tick();
    await nextRound(watcher);
    const [alert] = phone().received;

    expect(phone().received).toHaveLength(1);
    expect(alert?.message.title).toBe("Dune IMAX Verona");
    expect(alert?.message.path).toBe(`${SHOWING}?hunt=${huntId}`);
    expect(alert?.message.body).toMatch(/^Nuovi spettacoli\nmar 15\/12 /);
    expect(alert?.message.body).not.toMatch(/https?:|<|&amp;/);
    expect(watcher.state().notReceiving).toEqual({});
  });

  it("counts as a destination, without being an address", async () => {
    const { watcher } = await withPhone();

    expect(watcher.hasDestination()).toBe(true);
    expect(watcher.destinations().addresses).toEqual([]);
    expect(watcher.devices.views()).toEqual([expect.objectContaining({ name: "Phone", service: "Google", isDevice: true, problem: null })]);
  });

  it("keeps the round open while the subscription is over, says so, and receives it once after the renewal", async () => {
    const { watcher } = await withPhone();
    phone().gone.add("phone-token");
    await watcher.tick();
    await nextRound(watcher);
    const [lost] = watcher.devices.views();
    const state = watcher.devices.state(phone().subscription().endpoint);
    const renewed = await watcher.devices.renew(phone().subscription().endpoint, phone().subscription("new-token"));
    await nextRound(watcher);
    await nextRound(watcher);

    expect(lost?.problem).toMatchObject({ isLost: true, reason: "iscrizione finita, si rinnova aprendo l'app da quel dispositivo" });
    expect(state).toEqual({ state: "lost", id: lost?.id });
    expect(renewed).toBe(true);
    expect(phone().received.map(({ token }) => token)).toEqual(["new-token"]);
    expect(watcher.devices.views()).toEqual([{ ...lost, problem: null }]);
    expect(watcher.devices.state(phone().subscription("new-token").endpoint).state).toBe("listening");
    expect(watcher.devices.state(phone().subscription().endpoint)).toEqual({ state: "unknown", id: null });
  });

  it("tries again at the next round when the push service refuses", async () => {
    const { watcher } = await withPhone();
    phone().refusal = { status: 503, text: "" };
    await watcher.tick();
    const [refused] = watcher.devices.views();
    phone().refusal = null;
    await nextRound(watcher);

    expect(refused?.problem).toMatchObject({ isLost: false, reason: "risposta 503" });
    expect(titles()).toEqual(["Dune IMAX Verona"]);
    expect(watcher.devices.views()[0]?.problem).toBeNull();
  });

  it("receives the summary, the errors, the situation and the test", async () => {
    const { watcher, huntId } = await withPhone();
    await watcher.tick();
    await watcher.sendSnapshot(huntId);
    await watcher.sendTest(watcher.devices.views()[0]?.id ?? "");
    harness.set(Date.parse("2026-12-01T19:20:00Z"));
    await watcher.tick();
    harness.world.failHost("myuci---uci-backend-production-nfluwp7wga-oc.a.run.app", 503);
    for (let round = 0; round < 6; round += 1) await nextRound(watcher);

    expect(phone().received.map(({ message }) => [message.title, message.path])).toEqual([
      ["Dune IMAX Verona", `${SHOWING}?hunt=${huntId}`],
      ["Dune IMAX Verona", `${SHOWING}?hunt=${huntId}`],
      ["✅ Prova di cinema-watch", "/"],
      ["🗓 Riepilogo delle cacce", "/"],
      ["⚠️ Dune IMAX Verona: lettura non riuscita", `/hunts/${huntId}`],
    ]);
    expect(phone().received.map(({ message }) => message.body).join("\n")).not.toMatch(/<\/?b>|https?:/);
  });

  it("does not receive the tickets, whose picture holds the entrance code", async () => {
    const { watcher } = await withPhone();
    const outcome = await watcher.sendTicket(new Uint8Array([1]), "Dune");

    expect(outcome.ok).toBe(false);
    expect(phone().received).toEqual([]);
  });

  it("uses the same key after a restart", async () => {
    const { watcher } = await withPhone();
    const key = await watcher.devices.key();
    await watcher.tick();
    await watcher.close();
    const next = await harness.watcher();

    expect(await next.devices.key()).toBe(key);
    expect(phone().received[0]?.key).toBe(key);
    expect(next.devices.views()[0]?.name).toBe("Phone");
  });
});

describe("a phone next to the other destinations", () => {
  it("receives what they receive, and an alert is delivered when only one of them took it", async () => {
    const { watcher } = await withPhone((config) => {
      config.settings.notifications = [PRIMARY];
    });
    harness.world.refuse();
    await watcher.tick();
    await nextRound(watcher);

    expect(titles()).toEqual(["Dune IMAX Verona"]);
    expect(harness.world.sent).toEqual([]);
  });

  it("adds up to the destinations of the environment", async () => {
    await withPhone();
    const watcher = await harness.watcher({ env: { APPRISE_URLS: "ntfy://home" } });
    await watcher.tick();

    expect(titles()).toEqual(["Dune IMAX Verona"]);
    expect(harness.world.sent.map(({ address }) => address)).toContain("ntfy://home");
  });

  it("keeps its name when the settings are saved, and goes away with its name when deleted", async () => {
    const { watcher, config } = await withPhone();
    const id = watcher.devices.views()[0]?.id ?? "";
    await watcher.saveConfig(config, { ...NO_EDITS, names: { [id]: "Filippo's phone" } });
    const renamed = watcher.devices.views()[0]?.name;
    await watcher.saveConfig(config, { ...NO_EDITS, names: { [id]: "Filippo's phone" }, removed: [id] });

    expect(renamed).toBe("Filippo's phone");
    expect(watcher.devices.views()).toEqual([]);
    expect(JSON.parse(await file())).toMatchObject({ names: {}, devices: [] });
  });
});

describe("adding a device", () => {
  it("takes the place of the same phone: same subscription, previous one, or same name when it was lost", async () => {
    const { watcher } = await withPhone();
    const [first] = watcher.devices.views();
    await watcher.devices.add({ name: "Phone", subscription: phone().subscription() });
    await watcher.devices.add({ name: "Phone", subscription: phone().subscription("second"), previous: phone().subscription().endpoint });
    phone().gone.add("second");
    await watcher.tick();
    await watcher.devices.add({ name: "Phone", subscription: phone().subscription("third") });

    expect(watcher.devices.views()).toEqual([first]);
    expect(watcher.devices.state(phone().subscription("third").endpoint).state).toBe("listening");
  });

  it("numbers another phone with the same name, while the first one receives", async () => {
    const { watcher } = await withPhone();
    await watcher.devices.add({ name: "Phone", subscription: phone().subscription("tablet") });

    expect(watcher.devices.views().map(({ name }) => name)).toEqual(["Phone", "Phone 2"]);
  });

  it("refuses to renew a phone that was deleted", async () => {
    const { watcher, config } = await withPhone();
    await watcher.saveConfig(config, { ...NO_EDITS, removed: watcher.devices.views().map(({ id }) => id) });

    expect(await watcher.devices.renew(phone().subscription().endpoint, phone().subscription("new-token"))).toBe(false);
    expect(watcher.devices.views()).toEqual([]);
  });

  it("creates one key for two requests at the same time", async () => {
    await harness.seed();
    const watcher = await harness.watcher();
    const [first, second] = await Promise.all([watcher.devices.key(), watcher.devices.key()]);

    expect(first).toBe(second);
    expect(await watcher.devices.key()).toBe(first);
  });

  it("keeps the subscription out of the export and of the log", async () => {
    const lines: string[] = [];
    await withPhone();
    const watcher = await harness.watcher({ logSink: (line) => lines.push(line) });
    const { endpoint, keys } = phone().subscription();
    watcher.logger.warn(`${endpoint} phone-token ${keys.auth} ${keys.p256dh}`);

    expect(watcher.exportConfig({ credentials: true })).not.toContain("phone-token");
    expect(lines.at(-1)).toContain("*** *** *** ***");
  });

  it("starts again without devices when the file cannot be read, and says it in the log", async () => {
    await withPhone();
    await writeFile(join(harness.dataDir, "destinations.json"), "{broken");
    const lines: string[] = [];
    const watcher = await harness.watcher({ logSink: (line) => lines.push(line) });

    expect(watcher.devices.views()).toEqual([]);
    expect(lines.join("\n")).toContain("destinations.json cannot be read");
  });
});
