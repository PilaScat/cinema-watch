import { describe, expect, it } from "vitest";
import { TEXT_LIMIT, composeDigest, composeRound } from "../src/notify.js";
import type { ComposeContext, DigestEntry } from "../src/notify.js";
import type { Hunt, HuntEvent, RoundMessage, SeatSummary, ShowingSnapshot } from "../src/model.js";
import type { SeatGroup } from "../src/types.js";

function group(row: string, from: number, to: number, score = 1): SeatGroup {
  const seatIds: string[] = [];
  for (let n = from; n <= to; n++) seatIds.push(`${row}/${n}`);
  return { rowLabel: row, seatIds, score };
}

function seats(overrides: Partial<SeatSummary> = {}): SeatSummary {
  return { free: 40, sellable: 100, freeInZone: 8, sellableInZone: 30, ok: true, best: [group("H", 9, 11, 5)], ...overrides };
}

function showing(overrides: Partial<ShowingSnapshot> = {}): ShowingSnapshot {
  return {
    key: "k1",
    theatreSlug: "torino",
    movieSlug: "dune",
    movieTitle: "Dune",
    format: "IMAX",
    formatGroup: "imax",
    language: null,
    day: "2026-12-15",
    startsAt: "2026-12-15T20:30:00",
    time: "20:30",
    room: "Sala 3",
    cartUrl: "https://cart.example/1",
    hallKey: "11-1",
    screenName: "Sala 3",
    priceFrom: null,
    seats: seats(),
    ...overrides,
  };
}

function hunt(overrides: Partial<Hunt> = {}): Hunt {
  return {
    id: "abcd1234",
    name: "Dune IMAX",
    enabled: true,
    archivedAt: null,
    theatres: ["torino"],
    movie: { kind: "slug", slugs: ["dune"] },
    formats: [],
    window: { kind: "next", days: 30 },
    timeFrom: null,
    timeTo: null,
    weekdays: null,
    dayTimes: {},
    languages: null,
    zone: { kind: "absolute", rows: ["H"], seatFrom: null, seatTo: null },
    hallZones: {},
    together: 2,
    intervalMinutes: null,
    lastSeatsThreshold: 4,
    notify: { newShowings: true, seatsFreed: true, lastSeats: true, cancelled: true, moved: true, movieAppeared: true, digest: true },
    extraNotifications: [],
    ...overrides,
  };
}

function context(overrides: Partial<ComposeContext> = {}): ComposeContext {
  return {
    hunt: hunt(),
    publicUrl: null,
    albumSize: 3,
    theatreNames: { torino: "Torino Lingotto" },
    ...overrides,
  };
}

function created(key: string, extra: Partial<ShowingSnapshot> = {}): HuntEvent {
  return { kind: "newShowing", showing: showing({ key, ...extra }) };
}

function photoKeysOf(events: HuntEvent[], albumSize: number): string[] {
  return composeRound(events, context({ albumSize }))?.photoKeys ?? [];
}

describe("seat maps of a round", () => {
  it("puts seatsFreed first, then freeInZone, then best score, then start time", () => {
    const events: HuntEvent[] = [
      created("late-low", { startsAt: "2026-12-16T20:00:00", seats: seats({ freeInZone: 2 }) }),
      created("early-low", { startsAt: "2026-12-15T20:00:00", seats: seats({ freeInZone: 2 }) }),
      created("high-score", { seats: seats({ freeInZone: 2, best: [group("H", 1, 2, 9)] }) }),
      created("most", { seats: seats({ freeInZone: 20 }) }),
      { kind: "seatsFreed", showing: showing({ key: "freed", seats: seats({ freeInZone: 1 }) }), groups: [group("H", 9, 10)] },
    ];
    expect(photoKeysOf(events, 10)).toEqual(["freed", "most", "high-score", "early-low", "late-low"]);
  });
  it("limits to album size", () => {
    const events = [created("a"), created("b", { startsAt: "2026-12-15T21:00:00" }), created("c", { startsAt: "2026-12-15T22:00:00" })];
    expect(photoKeysOf(events, 2)).toEqual(["a", "b"]);
  });
  it("keeps keys unique", () => {
    const events: HuntEvent[] = [
      created("a"),
      { kind: "seatsFreed", showing: showing({ key: "a" }), groups: [] },
      created("a"),
    ];
    expect(photoKeysOf(events, 5)).toEqual(["a"]);
  });
  it("ignores showings without seat data, cancelled, appeared and empty last seats", () => {
    const events: HuntEvent[] = [
      created("no-seats", { seats: null }),
      { kind: "cancelled", showing: showing({ key: "gone" }) },
      { kind: "movieAppeared", movie: { slug: "x", title: "X", poster: null }, theatreSlug: "torino" },
      { kind: "lastSeats", showing: showing({ key: "empty" }), freeInZone: 0 },
      { kind: "lastSeats", showing: showing({ key: "few" }), freeInZone: 2 },
    ];
    expect(photoKeysOf(events, 5)).toEqual(["few"]);
  });
  it("uses the destination of a moved showing", () => {
    const events: HuntEvent[] = [{ kind: "moved", from: showing({ key: "old" }), to: showing({ key: "new" }) }];
    expect(photoKeysOf(events, 5)).toEqual(["new"]);
  });
  it("treats a showing without best groups as lowest score", () => {
    const events = [created("none", { seats: seats({ best: [] }) }), created("some")];
    expect(photoKeysOf(events, 5)).toEqual(["some", "none"]);
  });
});

function textOf(message: RoundMessage | null): string {
  return message?.text ?? "";
}

function linksOf(message: RoundMessage | null): string[] {
  return textOf(message).split("\n").filter((line) => line.includes("https://"));
}

function normalize(value: string): string {
  return value.replace(/\p{Zs}/gu, " ");
}

describe("composeRound basics", () => {
  it("returns nothing without events", () => {
    expect(composeRound([], context())).toBeNull();
  });

  it("writes one text with the purchase link and names the seat map to attach", () => {
    expect(composeRound([created("k1")], context())).toEqual({
      text: "🎬 <b>Dune IMAX</b>\n\n<b>Nuovi spettacoli</b>\nmar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona\nMigliori: H 9-11\n\nAcquista: https://cart.example/1",
      telegramText: "🎬 <b>Dune IMAX</b>\n\n<b>Nuovi spettacoli</b>\nmar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona\nMigliori: H 9-11\n\n<a href=\"https://cart.example/1\">Acquista</a>",
      photoKeys: ["k1"],
      note: { title: "Dune IMAX", body: "Nuovi spettacoli\nmar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona\nMigliori: H 9-11", path: "/showings/k1?hunt=abcd1234" },
    });
  });

  it("adds the price when known", () => {
    const text = normalize(textOf(composeRound([created("k1", { priceFrom: 14.9 })], context())));
    expect(text).toContain("40 liberi, 8 nella zona buona · da 14,90 €");
  });

  it("escapes HTML in best groups", () => {
    const event: HuntEvent = { kind: "seatsFreed", showing: showing(), groups: [group("<A", 1, 3)] };
    expect(textOf(composeRound([event], context()))).toContain("\nMigliori: &lt;A 1-3");
  });

  it("lists freed seats with the best groups", () => {
    const event: HuntEvent = {
      kind: "seatsFreed",
      showing: showing(),
      groups: [group("H", 9, 11), group("G", 8, 10)],
    };
    expect(textOf(composeRound([event], context()))).toBe(
      "🎬 <b>Dune IMAX</b>\n\n<b>Posti liberati</b>\nmar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona\nMigliori: H 9-11, G 8-10\n\nAcquista: https://cart.example/1",
    );
  });

  it("omits the best line when no groups are given", () => {
    const text = textOf(composeRound([{ kind: "seatsFreed", showing: showing(), groups: [] }], context()));
    expect(text).toBe(
      "🎬 <b>Dune IMAX</b>\n\n<b>Posti liberati</b>\nmar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona\n\nAcquista: https://cart.example/1",
    );
  });

  it("orders sections and formats every event kind", () => {
    const events: HuntEvent[] = [
      { kind: "movieAppeared", movie: { slug: "tenet", title: "Tenet", poster: null }, theatreSlug: "torino" },
      { kind: "cancelled", showing: showing({ key: "c", time: "18:00", startsAt: "2026-12-15T18:00:00" }) },
      { kind: "moved", from: showing({ key: "m1" }), to: showing({ key: "m2", day: "2026-12-16", time: "21:00", startsAt: "2026-12-16T21:00:00" }) },
      { kind: "lastSeats", showing: showing({ key: "l" }), freeInZone: 2 },
      created("n2", { day: "2026-12-16", time: "19:00", startsAt: "2026-12-16T19:00:00" }),
      created("n1", { time: "22:00", startsAt: "2026-12-15T22:00:00" }),
      { kind: "seatsFreed", showing: showing({ key: "f" }), groups: [group("H", 9, 10)] },
    ];
    expect(textOf(composeRound(events, context({ albumSize: 1 })))).toBe(
      [
        "🎬 <b>Dune IMAX</b>",
        "",
        "<b>Posti liberati</b>",
        "mar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona",
        "Migliori: H 9-10",
        "",
        "<b>Nuovi spettacoli</b>",
        "mar 15/12 22:00 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona",
        "Migliori: H 9-11",
        "mer 16/12 19:00 · Torino Lingotto · Sala 3 · IMAX · 40 liberi, 8 nella zona buona",
        "Migliori: H 9-11",
        "",
        "<b>Ultimi posti</b>",
        "mar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · 2 liberi nella zona buona",
        "Migliori: H 9-11",
        "",
        "<b>Spostati</b>",
        "mar 15/12 20:30 → mer 16/12 21:00 · Torino Lingotto · Sala 3",
        "",
        "<b>Annullati</b>",
        "mar 15/12 18:00 · Torino Lingotto · Sala 3 · IMAX",
        "",
        "<b>Film comparsi</b>",
        "Tenet a Torino Lingotto: da confermare nella pagina della caccia",
        "",
        "Acquista: https://cart.example/1",
      ].join("\n"),
    );
  });

  it("says when the last seats in the zone are gone", () => {
    const text = textOf(composeRound([{ kind: "lastSeats", showing: showing(), freeInZone: 0 }], context()));
    expect(text).toContain("mar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · zona buona esaurita");
  });

  it("falls back to the slug for an unknown theatre", () => {
    const text = textOf(composeRound([created("k1")], context({ theatreNames: {} })));
    expect(text).toContain("mar 15/12 20:30 · torino · Sala 3");
  });
});

describe("composeRound links", () => {
  const times = ["20:00", "20:30", "21:00", "21:30", "22:00"];
  const evening = times.map((time, index) => created(`k${index}`, { cartUrl: `https://cart.example/${index}`, time, startsAt: `2026-12-15T${time}:00` }));

  it("gives every showing a line, and a purchase link with its time to the ones with a seat map", () => {
    const message = composeRound(evening, context({ albumSize: 2 }));

    expect(message?.photoKeys).toEqual(["k0", "k1"]);
    expect(textOf(message).split("\n").filter((line) => line.startsWith("mar 15/12"))).toHaveLength(5);
    expect(linksOf(message)).toEqual(["Acquista 20:00: https://cart.example/0", "Acquista 20:30: https://cart.example/1"]);
  });

  it("links three showings at most, even with more seat maps", () => {
    const message = composeRound(evening, context({ albumSize: 5 }));

    expect(message?.photoKeys).toHaveLength(5);
    expect(linksOf(message)).toHaveLength(3);
  });

  it("adds the hall and the hunt with a public URL, tolerating trailing slashes", () => {
    expect(linksOf(composeRound([created("k1")], context({ publicUrl: "https://cw.example//" })))).toEqual([
      "Acquista: https://cart.example/1",
      "Apri sala: https://cw.example/showings/k1?hunt=abcd1234",
      "Apri caccia: https://cw.example/hunts/abcd1234",
    ]);
  });

  it("writes the time next to each hall when there are more", () => {
    expect(linksOf(composeRound(evening, context({ publicUrl: "https://cw.example", albumSize: 2 }))).slice(2)).toEqual([
      "Apri sala 20:00: https://cw.example/showings/k0?hunt=abcd1234",
      "Apri sala 20:30: https://cw.example/showings/k1?hunt=abcd1234",
      "Apri caccia: https://cw.example/hunts/abcd1234",
    ]);
  });

  it("writes the day too when the linked showings are on different days", () => {
    const late = { time: "23:10", startsAt: "2026-12-15T23:10:00" };
    const events = [created("k1", late), created("k2", { ...late, day: "2026-12-16", startsAt: "2026-12-16T23:10:00", cartUrl: "https://cart.example/2" })];

    expect(linksOf(composeRound(events, context({ publicUrl: "https://cw.example" })))).toEqual([
      "Acquista mar 15/12 23:10: https://cart.example/1",
      "Acquista mer 16/12 23:10: https://cart.example/2",
      "Apri sala mar 15/12 23:10: https://cw.example/showings/k1?hunt=abcd1234",
      "Apri sala mer 16/12 23:10: https://cw.example/showings/k2?hunt=abcd1234",
      "Apri caccia: https://cw.example/hunts/abcd1234",
    ]);
  });

  it("has no seat map and no purchase link when the seat map is missing", () => {
    const text = "🎬 <b>Dune IMAX</b>\n\n<b>Nuovi spettacoli</b>\nmar 15/12 20:30 · Torino Lingotto · Sala 3 · IMAX · pianta non disponibile";

    expect(composeRound([created("k1", { seats: null })], context())).toMatchObject({ text, telegramText: text, photoKeys: [] });
  });

  it("has only the text when films just appeared, with the hunt to confirm them", () => {
    const event: HuntEvent = { kind: "movieAppeared", movie: { slug: "tenet", title: "Tenet", poster: null }, theatreSlug: "torino" };
    const text = "🎬 <b>Dune IMAX</b>\n\n<b>Film comparsi</b>\nTenet a Torino Lingotto: da confermare nella pagina della caccia";

    const note = { title: "Dune IMAX", body: "Film comparsi\nTenet a Torino Lingotto: da confermare nella pagina della caccia", path: "/hunts/abcd1234" };

    expect(composeRound([event], context())).toEqual({ text, telegramText: text, photoKeys: [], note });
    expect(composeRound([event], context({ publicUrl: "https://cw.example" }))).toEqual({
      text: `${text}\n\nApri caccia: https://cw.example/hunts/abcd1234`,
      telegramText: `${text}\n\n<a href="https://cw.example/hunts/abcd1234">Apri caccia</a>`,
      photoKeys: [],
      note,
    });
  });

  it("writes the note of the phone without tags, entities and links", () => {
    const message = composeRound([created("k1", { room: "<Sala> & \"3\"" })], context({ hunt: hunt({ name: "A <b>&amp;</b> B" }), publicUrl: "https://cw.example" }));

    expect(message?.note.title).toBe("A <b>&amp;</b> B");
    expect(message?.note.body).toContain("· <Sala> & \"3\" ·");
    expect(message?.note.body).not.toContain("https://");
  });

  it.each<[string, HuntEvent[], string]>([
    ["one showing", [created("k1"), { kind: "seatsFreed", showing: showing({ key: "k1" }), groups: [] }], "/showings/k1?hunt=abcd1234"],
    ["a moved showing", [{ kind: "moved", from: showing({ key: "old" }), to: showing({ key: "new" }) }], "/showings/new?hunt=abcd1234"],
    ["two showings", [created("k1"), created("k2")], "/hunts/abcd1234"],
    ["a cancelled showing", [{ kind: "cancelled", showing: showing() }], "/hunts/abcd1234"],
    ["a showing and a cancelled one", [created("k1"), { kind: "cancelled", showing: showing({ key: "gone" }) }], "/hunts/abcd1234"],
  ])("opens from the phone the page that shows %s", (_what, events, path) => {
    expect(composeRound(events, context())?.note.path).toBe(path);
  });

  it("escapes HTML in names, titles and links", () => {
    const text = textOf(composeRound([created("k1", { cartUrl: "https://cart.example/?a=1&b=2" })], context({ hunt: hunt({ name: "<script>&" }), theatreNames: { torino: "A&B" } })));

    expect(text).toContain("🎬 <b>&lt;script&gt;&amp;</b>");
    expect(text).toContain("· A&amp;B ·");
    expect(text).toContain("Acquista: https://cart.example/?a=1&amp;b=2");
  });
});

describe("composeRound links for Telegram", () => {
  const evening = ["20:00", "20:30"].map((time, index) => created(`k${index}`, { cartUrl: `https://cart.example/${index}`, time, startsAt: `2026-12-15T${time}:00` }));

  function telegramLinksOf(events: HuntEvent[], over: Partial<ComposeContext>): string[] {
    const lines = composeRound(events, context(over))?.telegramText.split("\n") ?? [];
    return lines.slice(lines.lastIndexOf("") + 1);
  }

  it("puts everything on one line of words to tap for one showing", () => {
    expect(telegramLinksOf([created("k1")], { publicUrl: "https://cw.example/" })).toEqual([
      '<a href="https://cart.example/1">Acquista</a> · <a href="https://cw.example/showings/k1?hunt=abcd1234">Apri sala</a> · <a href="https://cw.example/hunts/abcd1234">Apri caccia</a>',
    ]);
  });

  it("gives each showing its line, with the time once, and the hunt the last one", () => {
    expect(telegramLinksOf(evening, { publicUrl: "https://cw.example" })).toEqual([
      '<a href="https://cart.example/0">Acquista 20:00</a> · <a href="https://cw.example/showings/k0?hunt=abcd1234">Apri sala</a>',
      '<a href="https://cart.example/1">Acquista 20:30</a> · <a href="https://cw.example/showings/k1?hunt=abcd1234">Apri sala</a>',
      '<a href="https://cw.example/hunts/abcd1234">Apri caccia</a>',
    ]);
  });

  it("has only the purchase without a public URL", () => {
    expect(telegramLinksOf(evening, {})).toEqual(['<a href="https://cart.example/0">Acquista 20:00</a>', '<a href="https://cart.example/1">Acquista 20:30</a>']);
  });

  it("escapes the address", () => {
    expect(telegramLinksOf([created("k1", { cartUrl: 'https://cart.example/?a="1"&b=2' })], {})).toEqual(['<a href="https://cart.example/?a=&quot;1&quot;&amp;b=2">Acquista</a>']);
  });

  it.each(["http://192.168.1.20:8790", "http://cinema.local:8080"])("makes a word to tap of %s", (publicUrl) => {
    expect(telegramLinksOf([created("k1", { seats: null })], { publicUrl })).toEqual([`<a href="${publicUrl}/hunts/abcd1234">Apri caccia</a>`]);
  });

  it.each(["http://localhost:8080", "http://cinema-watch:8080"])("writes %s in full, since Telegram drops the link of a name without dots", (publicUrl) => {
    expect(telegramLinksOf([created("k1", { seats: null })], { publicUrl })).toEqual([`Apri caccia: ${publicUrl}/hunts/abcd1234`]);
  });
});

describe("composeRound size limit", () => {
  const many = Array.from({ length: 64 }, (_, index) => {
    const minutes = 10 * 60 + index * 10;
    const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    return created(`k${index}`, {
      time,
      startsAt: `2026-12-15T${time}:00`,
      seats: seats({ freeInZone: 100 - index }),
    });
  });

  const charged = (text: string): number => text.length + text.split("\n").length - 1;

  it("is the one of Telegram", () => {
    expect(TEXT_LIMIT).toBe(4096);
  });

  it("truncates at a whole line, keeps the links and counts the omitted showings", () => {
    const text = textOf(composeRound(many, context({ publicUrl: "https://cw.example", albumSize: 3 })));
    const lines = text.split("\n");
    const shown = lines.filter((line) => line.startsWith("mar 15/12")).length;
    const omitted = Number(/^e altri (\d+)$/m.exec(text)?.[1]);

    expect(charged(text)).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(shown).toBeGreaterThan(0);
    expect(shown + omitted).toBe(64);
    expect(lines.slice(-9, -7)).toEqual([`e altri ${omitted}`, ""]);
    expect(lines.slice(-7).map((line) => line.split(":")[0])).toEqual(["Acquista 10", "Acquista 10", "Acquista 10", "Apri sala 10", "Apri sala 10", "Apri sala 10", "Apri caccia"]);
  });

  it("keeps the text for Telegram within the limit too, addresses included", () => {
    const text = composeRound(many, context({ publicUrl: "https://cw.example", albumSize: 3 }))?.telegramText ?? "";

    expect(charged(text)).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(charged(text)).toBeGreaterThan(TEXT_LIMIT - 200);
    expect(text).toMatch(/^e altri \d+$/m);
    expect(text.endsWith(">Apri caccia</a>")).toBe(true);
  });

  it("counts every line break twice, as Apprise does before splitting a text for Telegram", () => {
    const lineBreaks = 64;
    const sized = (room: string): string => textOf(composeRound(many.slice(0, 30).map((event) => (event.kind === "newShowing" ? { ...event, showing: { ...event.showing, room } } : event)), context()));
    const full = sized("Sala 3");
    const longest = Array.from({ length: 80 }, (_, extra) => sized("S".repeat(6 + extra))).filter((text) => !text.includes("e altri")).at(-1) ?? "";

    expect(full).not.toContain("e altri");
    expect(longest.split("\n").length - 1).toBeGreaterThan(lineBreaks - 5);
    expect(charged(longest)).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(charged(longest) + 30).toBeGreaterThan(TEXT_LIMIT);
  });
});

function digestEntries(): DigestEntry[] {
  return [
    {
      hunt: hunt({ name: "Dune IMAX" }),
      showings: [showing(), showing({ key: "k2", seats: seats({ ok: false }) }), showing({ key: "k3", seats: null })],
      mutedUntil: null,
    },
    { hunt: hunt({ id: "bbbb2222", name: "Tenet" }), showings: [], mutedUntil: null },
  ];
}

describe("style of the messages", () => {
  it("starts every text with one emoji and never uses exclamation marks", () => {
    const events: HuntEvent[] = [
      created("a"),
      { kind: "seatsFreed", showing: showing({ key: "b" }), groups: [group("H", 1, 2)] },
      { kind: "cancelled", showing: showing({ key: "c" }) },
      { kind: "movieAppeared", movie: { slug: "t", title: "T", poster: null }, theatreSlug: "torino" },
    ];
    const all = [textOf(composeRound(events, context({ publicUrl: "https://cw.example" }))), ...composeDigest(digestEntries())];
    expect(all).toHaveLength(2);
    for (const text of all) {
      expect(text).toMatch(/^\p{Extended_Pictographic}/u);
      expect(text.match(/\p{Extended_Pictographic}/gu)).toHaveLength(1);
      expect(text).not.toContain("!");
    }
  });
});

describe("composeDigest", () => {
  it("lists one line per hunt", () => {
    expect(composeDigest(digestEntries())).toEqual([
      "🗓 Riepilogo delle cacce\n\n<b>Dune IMAX</b>: 3 spettacoli, 1 con posti vicini nella zona buona\nmar 15/12 20:30 · Sala 3 · Migliori: H 9-11\n<b>Tenet</b>: nessuno spettacolo",
    ]);
  });

  it("adds under each hunt the showing with the best seats and its price", () => {
    const entries: DigestEntry[] = [
      {
        hunt: hunt({ name: "Dune IMAX" }),
        showings: [
          showing({ key: "a", seats: seats({ best: [group("C", 1, 2, 2)] }) }),
          showing({ key: "b", day: "2026-12-16", startsAt: "2026-12-16T21:00:00", time: "21:00", priceFrom: 14.9, seats: seats({ best: [group("H", 9, 11, 5)] }) }),
          showing({ key: "c", seats: seats({ ok: false, best: [group("A", 1, 3, 9)] }) }),
        ],
        mutedUntil: null,
      },
      { hunt: hunt({ id: "bbbb2222", name: "Senza posti" }), showings: [showing({ seats: seats({ ok: false }) })], mutedUntil: null },
    ];
    expect(composeDigest(entries)).toEqual([
      "🗓 Riepilogo delle cacce\n\n<b>Dune IMAX</b>: 3 spettacoli, 2 con posti vicini nella zona buona\nmer 16/12 21:00 · Sala 3 · Migliori: H 9-11 · da 14,90 €\n<b>Senza posti</b>: 1 spettacolo, 0 con posti vicini nella zona buona",
    ]);
  });

  it("uses the singular for one showing", () => {
    const entries = [{ hunt: hunt({ name: "Solo" }), showings: [showing()], mutedUntil: null }];
    expect(composeDigest(entries)).toEqual([
      "🗓 Riepilogo delle cacce\n\n<b>Solo</b>: 1 spettacolo, 1 con posti vicini nella zona buona\nmar 15/12 20:30 · Sala 3 · Migliori: H 9-11",
    ]);
  });

  it("marks muted hunts with the Rome time", () => {
    const entries = [
      { hunt: hunt({ name: "Dune IMAX" }), showings: [showing()], mutedUntil: Date.UTC(2026, 11, 15, 19, 30) },
      { hunt: hunt({ name: "Tenet" }), showings: [], mutedUntil: Date.UTC(2026, 11, 15, 8, 5) },
    ];
    expect(composeDigest(entries)).toEqual([
      "🗓 Riepilogo delle cacce\n\n<b>Dune IMAX</b>: 1 spettacolo, 1 con posti vicini nella zona buona · silenziata fino alle 20:30\nmar 15/12 20:30 · Sala 3 · Migliori: H 9-11\n<b>Tenet</b>: nessuno spettacolo · silenziata fino alle 09:05",
    ]);
  });

  it("escapes hunt names", () => {
    const entries = [{ hunt: hunt({ name: "A<B>&" }), showings: [], mutedUntil: null }];
    expect(composeDigest(entries)).toEqual(["🗓 Riepilogo delle cacce\n\n<b>A&lt;B&gt;&amp;</b>: nessuno spettacolo"]);
  });

  it("returns nothing without hunts", () => {
    expect(composeDigest([])).toEqual([]);
  });

  it("splits at whole lines above the limit of a text", () => {
    const entries: DigestEntry[] = Array.from({ length: 200 }, (_, index) => ({
      hunt: hunt({ id: "abcd1234", name: `Caccia numero ${String(index).padStart(3, "0")} con un nome lungo` }),
      showings: [],
      mutedUntil: null,
    }));
    const chunks = composeDigest(entries);
    expect(chunks.length).toBeGreaterThan(1);
    const lines: string[] = [];
    for (const chunk of chunks) {
      expect(chunk.length + chunk.split("\n").length - 1).toBeLessThanOrEqual(TEXT_LIMIT);
      expect(chunk.startsWith("🗓 Riepilogo delle cacce\n\n")).toBe(true);
      lines.push(...chunk.split("\n").slice(2));
    }
    expect(lines).toHaveLength(200);
    expect(lines[0]).toBe("<b>Caccia numero 000 con un nome lungo</b>: nessuno spettacolo");
    expect(lines[199]).toBe("<b>Caccia numero 199 con un nome lungo</b>: nessuno spettacolo");
  });
});
