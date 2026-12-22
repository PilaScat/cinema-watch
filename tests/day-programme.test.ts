import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Circuit } from "../src/circuits/types.js";
import { createDayProgramme, DAY_PROGRAMME_FILE, hasStarted, recording, type DayProgramme } from "../src/day-programme.js";
import { createStore } from "../src/store.js";
import type { Showing } from "../src/types.js";

const VERONA = "uci-cinemas-verona";
const TODAY = "2026-12-22";
const TOMORROW = "2026-12-23";

let folder: string;
let clock: number;

const at = (time: string, day = TODAY): number => Date.parse(`${day}T${time}:00+01:00`);

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "cinema-watch-"));
  clock = at("15:00");
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

function showing(key: string, time: string, over: Partial<Showing> = {}): Showing {
  return {
    key,
    theatreSlug: VERONA,
    movie: { slug: "dune", title: "Dune", poster: null },
    format: "2D",
    formatGroup: "2D",
    language: "ITA",
    day: TODAY,
    startsAt: `${TODAY}T${time}:00`,
    time,
    room: "Sala 1",
    durationMinutes: 150,
    cartUrl: "https://cart.example/1",
    ...over,
  };
}

function open(): Promise<DayProgramme> {
  return createDayProgramme(createStore(folder), () => clock);
}

function seen(programme: DayProgramme, listed: Showing[], day = TODAY): Array<[string, boolean]> {
  return (programme.withStarted(VERONA, new Map([[day, listed]])).get(TODAY) ?? []).map((item) => [item.key, item.delisted === true]);
}

describe("hasStarted", () => {
  it("starts at its minute, on the clock of Rome", () => {
    expect(hasStarted(showing("a", "20:30"), at("20:29"))).toBe(false);
    expect(hasStarted(showing("a", "20:30"), at("20:30"))).toBe(true);
  });

  it("looks at the real day of a showing after midnight", () => {
    const late = showing("a", "00:15", { startsAt: `${TOMORROW}T00:15:00` });

    expect(hasStarted(late, at("23:00"))).toBe(false);
    expect(hasStarted(late, at("00:15", TOMORROW))).toBe(true);
  });
});

describe("day programme", () => {
  it("keeps the started showings the circuit takes away, and marks them", async () => {
    const programme = await open();
    programme.record(VERONA, [showing("a", "14:00"), showing("b", "18:00")]);

    expect(seen(programme, [showing("b", "18:00")])).toEqual([["a", true], ["b", false]]);
  });

  it("leaves a started showing alone while the circuit still lists it", async () => {
    const programme = await open();
    const listed = [showing("a", "14:00")];
    programme.record(VERONA, listed);
    const programming = new Map([[TODAY, listed]]);

    expect(programme.withStarted(VERONA, programming)).toBe(programming);
  });

  it("does not show a showing that was taken away before its start, not even after that time", async () => {
    const programme = await open();
    programme.record(VERONA, [showing("a", "14:00"), showing("b", "18:00")]);
    programme.record(VERONA, []);
    clock = at("19:00");

    expect(seen(programme, [])).toEqual([["a", true]]);
  });

  it("keeps a started showing through many reads, and takes the new time of one that moved", async () => {
    const programme = await open();
    programme.record(VERONA, [showing("a", "14:00"), showing("b", "18:00")]);
    programme.record(VERONA, [showing("b", "18:30")]);
    clock = at("18:10");
    const early = seen(programme, []);
    clock = at("18:30");

    expect(early).toEqual([["a", true]]);
    expect(seen(programme, [])).toEqual([["a", true], ["b", true]]);
  });

  it("does not repeat a started showing the circuit lists under another day", async () => {
    const programme = await open();
    programme.record(VERONA, [showing("a", "14:00")]);

    expect(seen(programme, [showing("a", "14:00")], TOMORROW)).toEqual([]);
  });

  it("forgets the programme the day after", async () => {
    const programme = await open();
    programme.record(VERONA, [showing("a", "14:00")]);
    clock = at("09:00", TOMORROW);

    expect(seen(programme, [])).toEqual([]);
    expect(programme.unread([VERONA])).toEqual([VERONA]);
  });

  it("keeps the other cinemas apart", async () => {
    const programme = await open();
    programme.record("space-1028", [showing("a", "14:00")]);

    expect(seen(programme, [])).toEqual([]);
  });

  it("asks to read each cinema once a day: the hunted ones and those opened in the last 30 days", async () => {
    const programme = await open();
    programme.markOpened("space-1028");
    programme.markOpened(VERONA);
    const first = programme.unread([VERONA]);
    programme.record(VERONA, []);
    const second = programme.unread([VERONA]);
    clock = at("09:00", "2027-01-21");
    const lastDay = programme.unread([]);
    clock = at("09:00", "2027-01-22");

    expect(first).toEqual([VERONA, "space-1028"]);
    expect(second).toEqual(["space-1028"]);
    expect(lastDay).toEqual(["space-1028", VERONA]);
    expect(programme.unread([])).toEqual([]);
  });

  it("survives a restart, end time included", async () => {
    const programme = await open();
    programme.record(VERONA, [showing("a", "14:00", { endsAt: `${TODAY}T17:00:00` })]);
    programme.markOpened("space-1028");
    await programme.save();
    const again = await open();

    expect(again.withStarted(VERONA, new Map()).get(TODAY)).toEqual([{ ...showing("a", "14:00", { endsAt: `${TODAY}T17:00:00` }), delisted: true }]);
    expect(again.unread([])).toEqual(["space-1028"]);
  });

  it("writes only when something changed", async () => {
    const store = createStore(folder);
    const write = vi.spyOn(store, "writeJson");
    const programme = await createDayProgramme(store, () => clock);
    await programme.save();
    programme.record(VERONA, [showing("a", "14:00")]);
    await programme.save();
    programme.record(VERONA, [showing("a", "14:00")]);
    await programme.save();

    expect(write).toHaveBeenCalledTimes(1);
  });

  it("tries again after a write that failed", async () => {
    const store = createStore(folder);
    const write = vi.spyOn(store, "writeJson").mockRejectedValueOnce(new Error("disk full"));
    const programme = await createDayProgramme(store, () => clock);
    programme.record(VERONA, [showing("a", "14:00")]);

    await expect(programme.save()).rejects.toThrow("disk full");
    await programme.save();
    expect(write).toHaveBeenCalledTimes(2);
  });

  it.each(["not json", "{}", JSON.stringify({ version: 2, day: TODAY, theatres: {}, opened: { [VERONA]: TODAY } })])("starts empty from a file it does not know: %s", async (text) => {
    await writeFile(join(folder, DAY_PROGRAMME_FILE), text);

    expect((await open()).unread([])).toEqual([]);
  });
});

describe("recording", () => {
  function circuit(over: Partial<Circuit> = {}): { source: Circuit; asked: string[][] } {
    const asked: string[][] = [];
    const source: Circuit = {
      chain: "webtic",
      programmingSource: "Webtic",
      seatsSource: "Webtic",
      daysInOneRead: true,
      programming: () => Promise.resolve(new Map([[TODAY, [showing("a", "14:00")]], [TOMORROW, [showing("t", "14:00")]]])),
      programmingDays: (_slug, days) => {
        asked.push(days);
        return Promise.resolve(days.map((day) => ({ day, showings: day === TODAY ? [showing("a", "14:00")] : [showing("t", "14:00")] })));
      },
      seats: () => Promise.reject(new Error("not used")),
      cartUrl: () => null,
      ...over,
    };
    return { source, asked };
  }

  it("remembers today out of a whole programme", async () => {
    const programme = await open();
    await recording(circuit().source, programme, () => clock).programming(VERONA, true);

    expect(seen(programme, [])).toEqual([["a", true]]);
  });

  it("takes today too from a round that reads every day at once, without telling the round", async () => {
    const programme = await open();
    const { source, asked } = circuit();
    const results = await recording(source, programme, () => clock).programmingDays(VERONA, [TOMORROW], false);

    expect(asked).toEqual([[TODAY, TOMORROW]]);
    expect(results.map((result) => result.day)).toEqual([TOMORROW]);
    expect(seen(programme, [])).toEqual([["a", true]]);
  });

  it("asks nothing more of a circuit that reads one day at a time", async () => {
    const programme = await open();
    const { source, asked } = circuit({ daysInOneRead: false });
    const wrapped = recording(source, programme, () => clock);
    await wrapped.programmingDays(VERONA, [TOMORROW], false);
    const before = programme.unread([VERONA]);
    await wrapped.programmingDays(VERONA, [TODAY, TOMORROW], false);

    expect(asked).toEqual([[TOMORROW], [TODAY, TOMORROW]]);
    expect(before).toEqual([VERONA]);
    expect(programme.unread([VERONA])).toEqual([]);
  });

  it("forgets nothing when the reading fails", async () => {
    const programme = await open();
    programme.record(VERONA, [showing("a", "14:00"), showing("b", "18:00")]);
    const { source } = circuit({ programmingDays: (_slug, days) => Promise.resolve(days.map((day) => ({ day, error: new Error("down") }))) });
    await recording(source, programme, () => clock).programmingDays(VERONA, [TODAY], false);
    clock = at("18:30");

    expect(seen(programme, [])).toEqual([["a", true], ["b", true]]);
  });
});
