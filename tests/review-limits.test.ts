import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addressId } from "../src/apprise-address.js";
import { defaultConfig, parseConfig } from "../src/config.js";
import { resolveWindow } from "../src/dates.js";
import { HttpError } from "../src/errors.js";
import { createHttpClient } from "../src/http.js";
import { isQuiet } from "../src/watcher-rules.js";
import { parseMap } from "../src/webtic-direct.js";
import { fixture } from "./support/fake-world.js";
import { createHarness, duneHunt, PRIMARY, type Harness } from "./support/harness.js";

const NOON = Date.parse("2026-12-01T11:00:00Z");

describe("how far a hunt looks ahead", () => {
  it("reads at most 120 days from today, however late the last date is", () => {
    const days = resolveWindow({ kind: "fixed", from: "2026-12-15", to: "2099-12-31" }, new Date(NOON));

    expect(days).toHaveLength(120);
    expect(days[0]).toBe("2026-12-15");
    expect(days.at(-1)).toBe("2027-04-13");
  });

  it("keeps a shorter range as it is", () => {
    expect(resolveWindow({ kind: "fixed", from: "2026-12-15", to: "2026-12-16" }, new Date(NOON))).toEqual(["2026-12-15", "2026-12-16"]);
  });
});

describe("quiet hours", () => {
  it("are off, not endless, when they start and end at the same time", () => {
    const settings = { ...defaultConfig().settings, quietHours: { from: "22:00", to: "22:00" } };

    expect(isQuiet(settings, NOON)).toBe(false);
  });
});

describe("what a hunt can list", () => {
  it("accepts 100 cinemas and 20 extra destinations, and refuses more", () => {
    const config = defaultConfig();
    const slugs = Array.from({ length: 101 }, (_, index) => `cinema-${index}`);
    const addresses = Array.from({ length: 21 }, (_, index) => `ntfy://topic${index}`);
    const withLists = (theatres: string[], extraNotifications: string[]) => parseConfig({ ...config, hunts: [{ ...duneHunt(config), theatres, extraNotifications }] });

    expect(withLists(slugs.slice(0, 100), addresses.slice(0, 20)).ok).toBe(true);
    expect(withLists(slugs, []).ok).toBe(false);
    expect(withLists(["uci-cinemas-verona"], addresses).ok).toBe(false);
  });
});

describe("a hall that cannot be drawn", () => {
  const screen = fixture("webtic-direct/map-5116-2.json") as { DS: { MapSeats: { posti: Array<Record<string, unknown>> } } };
  const withSeats = (seats: Array<Record<string, unknown>>) => ({ ...screen, DS: { MapSeats: { ...screen.DS.MapSeats, posti: seats } } });

  it("is refused when it has no seats", () => {
    expect(() => parseMap(withSeats([]), 5116, 2, 0)).toThrow("no seats");
  });

  it("is refused when a seat sits outside any real hall", () => {
    const [first] = screen.DS.MapSeats.posti;

    expect(() => parseMap(withSeats([{ ...first, colonna: 5_000_000 }]), 5116, 2, 0)).toThrow("Column");
    expect(() => parseMap(withSeats([{ ...first, fila: -1 }]), 5116, 2, 0)).toThrow("Row");
  });
});

describe("requests waiting for one host", () => {
  it("are refused beyond the limit instead of piling up", async () => {
    const client = createHttpClient({
      allowedHosts: ["a.example.com"],
      userAgent: "test",
      fetch: () => new Promise<Response>(() => undefined),
      maxQueued: 2,
    });

    void client.getJson("https://a.example.com/1").catch(() => undefined);
    void client.getJson("https://a.example.com/2").catch(() => undefined);
    const third = client.getJson("https://a.example.com/3");

    await expect(third).rejects.toBeInstanceOf(HttpError);
    await expect(third).rejects.toMatchObject({ kind: "backoff" });
  });
});

describe("in the watcher", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  const sent = (): number => harness.world.sent.length;

  it("a hunt with an empty language list follows every language", async () => {
    await harness.seed((config) => {
      const [hunt] = config.hunts;
      if (hunt) hunt.languages = [];
    });
    const watcher = await harness.watcher();

    await watcher.tick();

    expect(Object.keys(watcher.state().hunts[watcher.config().hunts[0]?.id ?? ""]?.showings ?? {})).toEqual(["5116-575978"]);
  });

  it("sends the snapshot of a hunt once, not again within 30 seconds", async () => {
    await harness.seed();
    const watcher = await harness.watcher();
    const huntId = watcher.config().hunts[0]?.id ?? "";

    const first = await watcher.sendSnapshot(huntId);
    const afterFirst = sent();
    const second = await watcher.sendSnapshot(huntId);
    harness.advance(31_000);
    const third = await watcher.sendSnapshot(huntId);

    expect([first, second, third]).toEqual([true, false, true]);
    expect(afterFirst).toBeGreaterThan(0);
    expect(sent()).toBe(afterFirst * 2);
  });

  it("sends the test message once, not again within 30 seconds", async () => {
    await harness.seed();
    const watcher = await harness.watcher();

    const first = await watcher.sendTest(addressId(PRIMARY));
    const second = await watcher.sendTest(addressId(PRIMARY));

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(sent()).toBe(1);
  });

  it("counts the 30 seconds for each destination on its own", async () => {
    await harness.seed((config) => {
      config.settings.notifications = [PRIMARY, "ntfy://home"];
    });
    const watcher = await harness.watcher();

    const outcomes = [await watcher.sendTest(addressId(PRIMARY)), await watcher.sendTest(addressId("ntfy://home"))];

    expect(outcomes.map((outcome) => outcome.ok)).toEqual([true, true]);
  });
});
