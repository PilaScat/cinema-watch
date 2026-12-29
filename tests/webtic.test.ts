import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ApiShapeError } from "../src/errors.js";
import { createHttpClient } from "../src/http.js";
import type { Hall } from "../src/types.js";
import { HALL_TTL_MS, createMemoryHallStore, createSeatClient, parseSeatId, type HallStore, type SeatTransport } from "../src/webtic.js";
import { createWebticDirectClient, parseDirectOccupancy, parseMap } from "../src/webtic-direct.js";
import { createFakeWorld } from "./support/fake-world.js";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/webtic-direct/${name}.json`, import.meta.url), "utf-8"));
}

function transport() {
  const world = createFakeWorld();
  const http = createHttpClient({ allowedHosts: ["secure.webtic.it"], userAgent: "test", fetch: world.fetch });
  return { world, seats: createWebticDirectClient(http).seats };
}

describe("parseSeatId", () => {
  it.each([
    ["F/12", "F", 12],
    ["HX/3", "HX", 3],
    ["A/0", "A", 0],
    ["B/x", "B", null],
    ["B/", "B", null],
    ["B/1a", "B", null],
    ["B/-1", "B", null],
    ["A/B/7", "A/B", 7],
    ["/5", "", 5],
    ["NOSLASH", "NOSLASH", null],
    ["", "", null],
  ])("parses %j", (id, rowLabel, number) => {
    expect(parseSeatId(id)).toEqual({ rowLabel, number });
  });

  it("round-trips L/N", async () => {
    await fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((label) => !label.includes("/")),
        fc.nat(),
        (label, number) => {
          expect(parseSeatId(`${label}/${number}`)).toEqual({ rowLabel: label, number });
        },
      ),
    );
  });

  it("never throws on arbitrary input", async () => {
    await fc.assert(fc.property(fc.string(), (id) => parseSeatId(id).rowLabel !== undefined));
  });
});

describe("createSeatClient", () => {
  it("reads the performance and the occupancy through the transport", async () => {
    const { world, seats } = transport();
    const client = createSeatClient(seats, { hallStore: createMemoryHallStore() });

    expect((await client.performance(5116, 575978)).screenName).toBe("SALA 1 IMAX");
    expect(Object.keys((await client.occupancy(5116, 575978)).taken)).toHaveLength(192);
    expect(world.webticCalls).toEqual(["getPurchaseTicketsInfo", "getOccupancy"]);
  });

  it("exposes the hall time to live of a week", () => {
    expect(HALL_TTL_MS).toBe(604_800_000);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid id %s without a request", async (id) => {
    const { world, seats } = transport();
    const client = createSeatClient(seats, { hallStore: createMemoryHallStore() });
    await expect(client.performance(id, 1)).rejects.toThrow(ApiShapeError);
    await expect(client.performance(1, id)).rejects.toThrow(ApiShapeError);
    await expect(client.occupancy(id, 1)).rejects.toThrow(ApiShapeError);
    await expect(client.occupancy(1, id)).rejects.toThrow(ApiShapeError);
    await expect(client.hall(id, 1)).rejects.toThrow(ApiShapeError);
    await expect(client.hall(1, id)).rejects.toThrow(ApiShapeError);
    expect(world.requests).toEqual([]);
  });

  it("checks the hall ids itself, before the store and a transport that does not", async () => {
    const calls: string[] = [];
    const unchecked: SeatTransport = {
      performance: () => Promise.reject(new Error("performance")),
      occupancy: () => Promise.reject(new Error("occupancy")),
      screen: (localId, screenId, fetchedAt) => {
        calls.push("screen");
        return Promise.resolve({ key: `${localId}-${screenId}`, seats: [], fetchedAt });
      },
    };
    const store: HallStore = {
      get: (key) => {
        calls.push(`get ${key}`);
        return Promise.resolve(null);
      },
      set: () => Promise.resolve(),
    };
    const client = createSeatClient(unchecked, { hallStore: store });

    await expect(client.hall(0, 1)).rejects.toThrow(ApiShapeError);
    await expect(client.hall(1, 1.5)).rejects.toThrow(ApiShapeError);
    expect(calls).toEqual([]);
  });

  describe("hall", () => {
    it("downloads into an empty store", async () => {
      const { world, seats } = transport();
      const store = createMemoryHallStore();
      const client = createSeatClient(seats, { hallStore: store, now: () => 1000 });
      const result = await client.hall(5116, 2);
      expect(result.refreshed).toBe(true);
      expect(result.changed).toBe(false);
      expect(result.hall.seats).toHaveLength(236);
      expect(result.hall.fetchedAt).toBe(1000);
      expect(await store.get("5116-2")).toEqual(result.hall);
      expect(world.webticCalls).toEqual(["getMapSeats"]);
    });

    it("uses the cached hall within the ttl", async () => {
      const { world, seats } = transport();
      let clock = 0;
      const client = createSeatClient(seats, { hallStore: createMemoryHallStore(), now: () => clock });
      await client.hall(5116, 2);
      clock = HALL_TTL_MS - 1;
      const result = await client.hall(5116, 2);
      expect(result).toMatchObject({ refreshed: false, changed: false });
      expect(world.webticCalls).toHaveLength(1);
    });

    it("refreshes once the ttl has passed", async () => {
      const { world, seats } = transport();
      let clock = 0;
      const client = createSeatClient(seats, { hallStore: createMemoryHallStore(), now: () => clock });
      await client.hall(5116, 2);
      clock = HALL_TTL_MS;
      const result = await client.hall(5116, 2);
      expect(result).toMatchObject({ refreshed: true, changed: false });
      expect(result.hall.fetchedAt).toBe(HALL_TTL_MS);
      expect(world.webticCalls).toHaveLength(2);
    });

    it("keeps the cache when the occupancy only has known seats", async () => {
      const { world, seats } = transport();
      const client = createSeatClient(seats, { hallStore: createMemoryHallStore(), now: () => 0 });
      await client.hall(5116, 2);
      const occupancy = parseDirectOccupancy(fixture("occupancy-5116-575978"), 5116, 575978);
      const result = await client.hall(5116, 2, occupancy);
      expect(result.refreshed).toBe(false);
      expect(world.webticCalls).toHaveLength(1);
    });

    it("refreshes and reports a change when the occupancy has unknown seats", async () => {
      const { seats } = transport();
      const store = createMemoryHallStore();
      const stale = parseMap(fixture("map-5116-2"), 5116, 2, 0);
      const reduced: Hall = { ...stale, seats: stale.seats.slice(1) };
      await store.set(reduced);
      const client = createSeatClient(seats, { hallStore: store, now: () => 10 });
      const occupancy = { key: "5116-575978", taken: { "A/1": "sold" as const } };
      const result = await client.hall(5116, 2, occupancy);
      expect(result.refreshed).toBe(true);
      expect(result.changed).toBe(true);
      expect(result.hall.seats).toHaveLength(236);
      expect((await store.get("5116-2"))?.seats).toHaveLength(236);
    });

    it("reports no change when the refreshed hall has the same seats", async () => {
      const { seats } = transport();
      const store = createMemoryHallStore();
      await store.set({ ...parseMap(fixture("map-5116-2"), 5116, 2, 0), seats: [...parseMap(fixture("map-5116-2"), 5116, 2, 0).seats].reverse() });
      const client = createSeatClient(seats, { hallStore: store, now: () => HALL_TTL_MS + 1 });
      expect(await client.hall(5116, 2)).toMatchObject({ refreshed: true, changed: false });
    });

    it("reports a change when the seat count differs", async () => {
      const { seats } = transport();
      const store = createMemoryHallStore();
      const full = parseMap(fixture("map-5116-2"), 5116, 2, 0);
      await store.set({ ...full, seats: [...full.seats, { ...full.seats[0]!, id: "Z/99" }] });
      const client = createSeatClient(seats, { hallStore: store, now: () => HALL_TTL_MS + 1 });
      expect(await client.hall(5116, 2)).toMatchObject({ refreshed: true, changed: true });
    });

    it("reports a change when a seat gives way to another and the count stays", async () => {
      const { seats } = transport();
      const store = createMemoryHallStore();
      const full = parseMap(fixture("map-5116-2"), 5116, 2, 0);
      await store.set({ ...full, seats: [{ ...full.seats[0]!, id: "Z/99" }, ...full.seats.slice(1)] });
      const client = createSeatClient(seats, { hallStore: store, now: () => HALL_TTL_MS + 1 });
      expect(await client.hall(5116, 2)).toMatchObject({ refreshed: true, changed: true });
    });

    it("keeps halls of different screens apart", async () => {
      const { seats } = transport();
      const client = createSeatClient(seats, { hallStore: createMemoryHallStore(), now: () => 0 });
      const first = await client.hall(5116, 2);
      const second = await client.hall(5124, 69);
      expect(first.hall.seats).toHaveLength(236);
      expect(second.hall.seats).toHaveLength(138);
    });

    it("uses Date.now by default", async () => {
      const { seats } = transport();
      const client = createSeatClient(seats, { hallStore: createMemoryHallStore() });
      const before = Date.now();
      const { hall } = await client.hall(5116, 4);
      expect(hall.fetchedAt).toBeGreaterThanOrEqual(before);
    });
  });
});
