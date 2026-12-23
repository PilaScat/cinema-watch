import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAY_PROGRAMME_FILE } from "../src/day-programme.js";
import { createStore } from "../src/store.js";
import { fixture } from "./support/fake-world.js";
import { createHarness, MINUTE, type Harness } from "./support/harness.js";
import { createWebApp, UCI_HOST } from "./support/web.js";

const VERONA = "uci-cinemas-verona";
const DAY = "2026-12-16";
const FILM = `/theatres/${VERONA}/movies/avengers-doomsday`;
const READ_ALL = `GET ${UCI_HOST}/api/theatres/${VERONA}/programming`;

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness(Date.parse(`${DAY}T08:30:00+01:00`));
  harness.world.setProgramming(VERONA, "2026-12-15", { data: [] });
});

afterEach(async () => {
  await harness.dispose();
});

function clockTo(time: string): void {
  harness.set(Date.parse(`${DAY}T${time}:00+01:00`));
}

function circuitDrops(dropped: (time: string) => boolean): void {
  const withoutDropped = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.filter((item: { starts_at?: string }) => typeof item?.starts_at !== "string" || !dropped(item.starts_at.slice(11, 16))).map(withoutDropped);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutDropped(item)]));
  };
  harness.world.setProgramming(VERONA, DAY, withoutDropped(fixture(`uci/programming-${VERONA}-${DAY}.json`)));
}

interface Row {
  time: string;
  link: boolean;
  map: boolean;
}

function rowsOf(html: string): Row[] {
  return html
    .split(/<li(?=[ >])/)
    .slice(1)
    .flatMap((row): Row[] => {
      const time = /class="font-display[^>]*>(\d\d:\d\d)</.exec(row)?.[1];
      return time === undefined ? [] : [{ time, link: row.includes('href="/showings/'), map: row.includes("/preview?") }];
    });
}

function listed(html: string): { next: Row[]; started: Row[]; label: string; open: boolean } {
  const [, tag = "", label = "", group = ""] = /<details([^>]*)><summary[^>]*>(Già iniziati \(\d+\))<\/summary>([\s\S]*?)<\/details>/.exec(html) ?? [];
  return { next: rowsOf(html.replace(group, "")), started: rowsOf(group), label, open: tag.includes("open") };
}

describe("showings of today already started", () => {
  it("stay on the page of the film, in a closed group after the next ones, once the circuit takes them away", async () => {
    const { instance } = await createWebApp(harness);
    await instance.request(`/theatres/${VERONA}`);
    clockTo("19:30");
    circuitDrops((time) => time < "19:20");

    const { next, started, label, open } = listed(await (await instance.request(FILM)).text());

    expect(started.map((row) => row.time)).toEqual(["09:40", "10:40", "11:40", "12:20", "13:30", "14:30", "15:30", "16:10", "17:20", "18:20", "19:20"]);
    expect([label, open]).toEqual(["Già iniziati (11)", false]);
    expect(started.filter((row) => !row.link && !row.map)).toHaveLength(10);
    expect(started.at(-1)).toEqual({ time: "19:20", link: true, map: true });
    expect(next.map((row) => row.time)).toEqual(next.map((row) => row.time).sort());
    expect(next).toHaveLength(7);
    expect(next.every((row) => row.link)).toBe(true);
  });

  it("open on their own when no other showing is left that day", async () => {
    const { instance } = await createWebApp(harness);
    await instance.request(`/theatres/${VERONA}`);
    clockTo("23:55");

    const { next, started, open } = listed(await (await instance.request(`${FILM}?day=${DAY}`)).text());

    expect([next.length, started.length, open]).toEqual([0, 18, true]);
  });

  it("do not take the place of the next ones among the 12 with the seats", async () => {
    const { instance } = await createWebApp(harness);
    await instance.request(`/theatres/${VERONA}`);
    clockTo("13:00");
    circuitDrops((time) => time < "13:00");

    const some = await (await instance.request(FILM)).text();
    const all = await (await instance.request(`${FILM}?all=1`)).text();

    expect(listed(some).started).toHaveLength(4);
    expect(listed(some).next).toHaveLength(12);
    expect(some).toContain("Mostra tutti (14)");
    expect(listed(all).next).toHaveLength(14);
  });

  it("do not include one cancelled before its start", async () => {
    const { instance } = await createWebApp(harness);
    await instance.request(`/theatres/${VERONA}`);
    clockTo("12:00");
    circuitDrops((time) => time < "12:00" || time === "14:30");
    await instance.request(`/theatres/${VERONA}`);
    clockTo("19:30");
    circuitDrops((time) => time < "19:30");

    const { next, started } = listed(await (await instance.request(FILM)).text());
    const times = [...next, ...started].map((row) => row.time);

    expect(times).toHaveLength(17);
    expect(times).not.toContain("14:30");
  });

  it("keep a film whose last showing has started on the page of its cinema, but not among the films to hunt", async () => {
    const { instance } = await createWebApp(harness);
    const films = async (): Promise<string[]> => Object.values((await (await instance.request(`/api/movies?theatres=${VERONA}`)).json()) as Array<{ slug: string }>).map((film) => film.slug);
    await instance.request(`/theatres/${VERONA}`);
    const morning = await films();
    clockTo("23:55");
    harness.world.setProgramming(VERONA, DAY, { data: [] });

    expect(await (await instance.request(`/theatres/${VERONA}`)).text()).toContain(`href="${FILM}"`);
    expect([morning, await films()]).toEqual([["avengers-doomsday"], []]);
  });

  it("are gone the day after", async () => {
    const { instance } = await createWebApp(harness);
    await instance.request(`/theatres/${VERONA}`);
    harness.set(Date.parse("2026-12-17T10:00:00+01:00"));
    harness.world.setProgramming(VERONA, DAY, { data: [] });

    expect(await (await instance.request(`/theatres/${VERONA}`)).text()).not.toContain(`href="${FILM}"`);
  });
});

describe("morning reading", () => {
  const reads = (): number => harness.world.requests.filter((request) => request === READ_ALL).length;

  async function ticked(): Promise<number> {
    const before = reads();
    const watcher = await harness.watcher();
    await watcher.tick();
    await watcher.close();
    return reads() - before;
  }

  it("reads an opened cinema without a hunt at the first round of the day after, once", async () => {
    const { instance } = await createWebApp(harness, { mutate: (config) => (config.hunts = []) });
    await instance.request(`/theatres/${VERONA}`);
    harness.set(Date.parse("2026-12-17T08:30:00+01:00"));
    const first = await ticked();
    harness.advance(5 * MINUTE);

    expect([first, await ticked()]).toEqual([1, 0]);
  });

  it("waits for the end of the quiet hours", async () => {
    const { instance } = await createWebApp(harness, {
      mutate: (config) => {
        config.hunts = [];
        config.settings.quietHours = { from: "00:00", to: "09:00" };
      },
    });
    await instance.request(`/theatres/${VERONA}`);
    harness.set(Date.parse("2026-12-17T08:30:00+01:00"));
    const quiet = await ticked();
    harness.advance(31 * MINUTE);

    expect([quiet, await ticked()]).toEqual([0, 1]);
  });

  it("reads nothing for a cinema only looked at by a prefetch", async () => {
    const { instance } = await createWebApp(harness, { mutate: (config) => (config.hunts = []) });
    await instance.request(`/theatres/${VERONA}`, { headers: { "sec-purpose": "prefetch" } });
    harness.set(Date.parse("2026-12-17T08:30:00+01:00"));

    expect(await ticked()).toBe(0);
  });

  it("reads the cinema of an active hunt, even if the page was never opened", async () => {
    await createWebApp(harness, {
      mutate: (config) => {
        const [hunt] = config.hunts;
        if (hunt) hunt.window = { kind: "fixed", from: "2026-12-20", to: "2026-12-21" };
      },
    });

    expect(await ticked()).toBe(1);
  });

  it("reads a favourite cinema every morning, long after it was last opened", async () => {
    const { watcher } = await createWebApp(harness, { mutate: (config) => (config.hunts = []) });
    await watcher.setFavourite(VERONA, true);
    const first = await ticked();
    harness.set(Date.parse("2027-02-17T08:30:00+01:00"));
    const later = await ticked();
    await watcher.setFavourite(VERONA, false);
    harness.set(Date.parse("2027-02-18T08:30:00+01:00"));

    expect([first, later, await ticked()]).toEqual([1, 1, 0]);
  });

  it("tries again a cinema that did not answer, ten minutes later", async () => {
    const { instance, watcher } = await createWebApp(harness, { mutate: (config) => (config.hunts = []) });
    await instance.request(`/theatres/${VERONA}`);
    harness.set(Date.parse("2026-12-17T08:30:00+01:00"));
    const read = async (): Promise<unknown> => {
      await watcher.tick();
      await vi.waitFor(async () => expect(await saved()).toMatchObject({ day: "2026-12-17" }));
      return Object.keys((await saved()).theatres);
    };
    const saved = async (): Promise<{ day: string; theatres: object }> => (await createStore(harness.dataDir).readJson(DAY_PROGRAMME_FILE)) as { day: string; theatres: object };
    harness.world.failHost(UCI_HOST, 500);
    const failed = await read();
    harness.world.restoreHost(UCI_HOST);
    harness.advance(9 * MINUTE);
    const early = await read();
    harness.advance(MINUTE);
    await watcher.tick();

    expect([failed, early]).toEqual([[], []]);
    await vi.waitFor(async () => expect(Object.keys((await saved()).theatres)).toEqual([VERONA]));
  });
});
