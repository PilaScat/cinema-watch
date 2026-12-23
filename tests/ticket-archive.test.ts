import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDurationLookup, durationIn } from "../src/tickets/duration.js";
import { finished, parseTicketFile, showtimeOf, type Ticket, type TicketDraft } from "../src/tickets/model.js";
import type { IsoDay, Showing, Theatre } from "../src/types.js";
import { beinascoVenues, createHarness, MINUTE, type Harness } from "./support/harness.js";
import { createWebApp } from "./support/web.js";

const HOUR = 60 * MINUTE;
const draft: TicketDraft = { title: "Dune - Parte Tre", day: "2026-12-15", time: "20:30", theatre: "UCI Cinemas Verona", address: "", room: "SALA 1 IMAX", sector: "PLATEA", row: "H", seat: "9", kind: "", total: null, order: "", code: "A" };
const saved = { ...draft, id: "abcdefghijkl", addedAt: 1 };
const ticket: Ticket = { ...saved, durationMinutes: null };
const STARTS = showtimeOf(draft);

function showing(title: string, startsAt: string, durationMinutes: number | null): Showing {
  return { key: `1-${startsAt}`, theatreSlug: "uci-cinemas-verona", movie: { slug: "x", title, poster: null }, format: "2D", formatGroup: "2D", language: "ITA", day: startsAt.slice(0, 10), startsAt, time: startsAt.slice(11, 16), room: "", durationMinutes, cartUrl: "" };
}

describe("end of the showing of a ticket", () => {
  it("is the length of the film and 35 minutes after the start", () => {
    const known = { ...ticket, durationMinutes: 140 };

    expect(finished(known, STARTS + 175 * MINUTE - 1)).toBe(false);
    expect(finished(known, STARTS + 175 * MINUTE)).toBe(true);
  });

  it("is three hours after the start when the length is not known", () => {
    expect(finished(ticket, STARTS + 3 * HOUR - 1)).toBe(false);
    expect(finished(ticket, STARTS + 3 * HOUR)).toBe(true);
  });
});

describe("tickets file", () => {
  it("reads the tickets saved by the versions without the length", () => {
    expect(parseTicketFile({ version: 1, tickets: [saved] })).toEqual([ticket]);
    expect(parseTicketFile({ version: 2, tickets: [{ ...ticket, durationMinutes: 140 }] })).toEqual([{ ...ticket, durationMinutes: 140 }]);
  });

  it("reads nothing from a file of another version", () => {
    expect(parseTicketFile({ version: 3, tickets: [] })).toEqual([]);
    expect(parseTicketFile({ version: 2, tickets: [saved] })).toEqual([]);
    expect(parseTicketFile(null)).toEqual([]);
  });
});

describe("length of the film of a ticket", () => {
  it("comes from the same film in the cinema, first from the showing of the ticket", () => {
    const showings = [showing("Avengers: Doomsday", "2026-12-15T20:30:00", 170), showing("Dune: Parte Tre", "2026-12-16T18:00:00", 141), showing("Dune: Parte Tre Sala Imax", "2026-12-15T20:30:00", 140)];

    expect(durationIn(ticket, showings)).toBe(140);
    expect(durationIn(ticket, showings.slice(0, 2))).toBe(141);
    expect(durationIn(ticket, showings.slice(0, 1))).toBeNull();
    expect(durationIn(ticket, [showing("Dune: Parte Tre", "2026-12-15T20:30:00", null), showing("Dune: Parte Tre", "2026-12-15T20:30:00", 0)])).toBeNull();
  });

  const theatre: Theatre = { slug: "uci-cinemas-verona", name: "UCI Cinemas Verona", city: "", province: null, region: null, isLuxe: false, screens: [], lat: null, lon: null, chain: "uci" };

  function lookupWith(programme: Showing[]) {
    const asked: string[] = [];
    let clock = STARTS - 24 * HOUR;
    const lookup = createDurationLookup({
      theatres: () => Promise.resolve([theatre]),
      programming: (slug) => {
        asked.push(slug);
        return Promise.resolve(new Map<IsoDay, Showing[]>([["2026-12-15", programme]]));
      },
      now: () => clock,
    });
    return { lookup, asked, advance: (ms: number) => (clock += ms) };
  }

  it("is asked only for the tickets that lack it, in a cinema of the list and before the end", async () => {
    const { lookup, asked, advance } = lookupWith([showing("Dune: Parte Tre", "2026-12-15T20:30:00", 140)]);

    expect(await lookup([{ ...ticket, durationMinutes: 140 }, { ...ticket, id: "b", theatre: "" }, { ...ticket, id: "c", theatre: "Cinema Inventato" }])).toEqual(new Map());
    expect(asked).toEqual([]);
    expect(await lookup([ticket])).toEqual(new Map([[ticket.id, 140]]));
    advance(28 * HOUR);
    expect(await lookup([{ ...ticket, id: "d" }])).toEqual(new Map());
    expect(asked).toEqual(["uci-cinemas-verona"]);
  });

  it("is asked again after six hours when the cinema did not have it", async () => {
    const { lookup, asked, advance } = lookupWith([]);

    await lookup([ticket]);
    advance(6 * HOUR - 1);
    await lookup([ticket]);
    expect(asked).toHaveLength(1);
    advance(1);
    await lookup([ticket]);
    expect(asked).toHaveLength(2);
  });
});

describe("archived tickets", () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  const file = (): string => join(harness.dataDir, "tickets.json");
  const save = (tickets: Ticket[]): Promise<void> => writeFile(file(), JSON.stringify({ version: 2, tickets }));

  it("gives a length to the tickets saved before, at the first round, and keeps their codes", async () => {
    const { watcher } = await createWebApp(harness);
    await writeFile(file(), JSON.stringify({ version: 1, tickets: [saved] }));

    await watcher.tick();

    expect(await watcher.tickets.list()).toEqual([{ ...ticket, durationMinutes: 140 }]);
    expect(JSON.parse(await readFile(file(), "utf8"))).toMatchObject({ version: 2, tickets: [{ code: "A", durationMinutes: 140 }] });
  });

  it("keeps the round going when the programme of the cinema does not answer", async () => {
    const { watcher } = await createWebApp(harness, { mutate: (config) => (config.hunts = []), spaceVenues: beinascoVenues(harness.now()) });
    const beinasco = { ...ticket, id: "beinascobein", theatre: "The Space Beinasco" };
    await save([beinasco, { ...ticket, code: "B" }]);
    harness.world.failHost("www.thespacecinema.it", 503);

    await watcher.tick();

    expect((await watcher.tickets.list()).map((item) => item.durationMinutes)).toEqual([null, 140]);
  });

  it("move under Archived when the showing ends, the latest first, and stay there a week", async () => {
    const { instance, watcher } = await createWebApp(harness);
    await save([ticket, { ...ticket, id: "sameshowings", seat: "10", code: "D" }, { ...ticket, id: "secondsecond", time: "21:00", code: "B" }, { ...ticket, id: "laterlaterla", day: "2026-12-26", code: "C" }]);
    await watcher.tick();
    const sections = async (): Promise<string[][]> => {
      const html = await (await instance.request("/tickets")).text();
      const [current = "", archived = ""] = html.split('<details class="mt-8"');
      return [current, archived].map((part) => [...part.matchAll(/<img src="\/tickets\/([a-z0-9]{12})\/card\.png"/g)].map((match) => match[1] ?? ""));
    };

    harness.set(STARTS + 175 * MINUTE - 1);
    expect(await sections()).toEqual([[ticket.id, "sameshowings", "secondsecond", "laterlaterla"], []]);
    harness.set(STARTS + 175 * MINUTE);
    expect(await sections()).toEqual([["secondsecond", "laterlaterla"], [ticket.id, "sameshowings"]]);
    harness.set(STARTS + 205 * MINUTE);
    expect(await sections()).toEqual([["laterlaterla"], ["secondsecond", ticket.id, "sameshowings"]]);
    expect(await (await instance.request("/tickets")).text()).toMatch(/Archiviati \(\d+\)<\/summary>/);
    harness.set(STARTS + 7 * 24 * HOUR + 30 * MINUTE + 1);
    expect(await sections()).toEqual([["laterlaterla"], []]);
  });

  it("says there are no tickets when all are archived", async () => {
    const { instance, watcher } = await createWebApp(harness);
    await watcher.tickets.add([draft]);
    harness.set(STARTS + 3 * HOUR);

    const html = await (await instance.request("/tickets")).text();

    expect(html.split("<details")[0]).toContain("Nessun biglietto.");
    expect(html).toContain("<details");
  });
});
