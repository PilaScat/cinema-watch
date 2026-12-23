import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createEventLog, EVENTS_KEPT, ROUNDS_KEPT, type EventEntry } from "../src/events.js";
import { createStore } from "../src/store.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cinema-watch-events-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const entry = (kind: string, t: number): EventEntry => ({ t, huntId: "dune0001", kind, key: null, detail: null });
const count = (entries: EventEntry[], kind: string) => entries.filter((item) => item.kind === kind).length;

describe("event log", () => {
  it("counts rounds and events apart, so the rounds never push the events out", async () => {
    const log = createEventLog(createStore(dir));
    await createStore(dir).appendLine("events.jsonl", JSON.stringify(entry("newShowing", 1)));

    await log.add(Array.from({ length: ROUNDS_KEPT + 40 }, (_unused, index) => entry(index % 2 === 0 ? "round" : "error", index + 2)));
    const entries = await log.list();

    expect(count(entries, "round") + count(entries, "error")).toBe(ROUNDS_KEPT);
    expect(count(entries, "newShowing")).toBe(1);
    expect(entries.at(-1)?.t).toBe(1);
    expect(entries[0]?.t).toBe(ROUNDS_KEPT + 41);
  });

  it("drops the oldest events past the limit and keeps the order", async () => {
    const store = createStore(dir);
    const log = createEventLog(store);

    await log.add([entry("round", 0), ...Array.from({ length: EVENTS_KEPT + 3 }, (_unused, index) => entry("moved", index + 1))]);
    const times = (await log.list()).map((item) => item.t);

    expect(times).toHaveLength(EVENTS_KEPT + 1);
    expect(times.slice(-2)).toEqual([4, 0]);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect((await log.list(5)).map((item) => item.t)).toEqual(times.slice(0, 5));
  });
});
