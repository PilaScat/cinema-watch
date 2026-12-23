import { describe, expect, it } from "vitest";
import { ApiShapeError, WebticError } from "../src/errors.js";
import { createHttpClient } from "../src/http.js";
import { regionOfPostalCode, regionOfProvince } from "../src/regions.js";
import type { HttpClient } from "../src/types.js";
import { filterShowings } from "../src/uci.js";
import {
  createWebticDirectClient,
  localIdOfSlug,
  moviesOf,
  parseDirectOccupancy,
  parseMap,
  parsePerformanceInfo,
  parseScheduling,
  parseTitle,
  parseVenueCandidates,
  webticCartUrl,
  webticSlug,
} from "../src/webtic-direct.js";
import { createFakeWorld, fixture } from "./support/fake-world.js";

const MERLATA = "webtic-5779";
const NOW = new Date("2026-10-17T10:00:00Z");

function merlata() {
  return parseScheduling(fixture("webtic-direct/scheduling-5779.json"), MERLATA);
}

function all() {
  return [...merlata().values()].flat();
}

function locals(Locals: Record<string, unknown>, Titles: unknown[] = []) {
  return { userdata: { StatusOk: true }, DS: { LocalsTitles: { Locals, Titles } } };
}

function venue(LocalId: number, fields: Record<string, unknown>) {
  return { LocalId, Description: `Cinema ${LocalId}`, District: "Verona", DistrictAbbreviation: "VR", Town: "Verona", Latitude: null, Longitude: null, ...fields };
}

function scheduling(Events: unknown[]) {
  return { userdata: { StatusOk: true }, DS: { Scheduling: { LocalId: 9, Events } } };
}

function performanceOn(PerformanceId: number, day: string) {
  return { PerformanceId, Time: "21:00", StartTime: `${day}T21:00:00` };
}

describe("parseVenueCandidates", () => {
  it("keeps the venues with films or a cinema name and drops UCI, stages and the rest", () => {
    const venues = parseVenueCandidates(fixture("webtic-direct/locals.json"));

    expect(venues.map((venue) => venue.slug)).toEqual(["webtic-5851", "webtic-5779", "webtic-5631", "webtic-5848"]);
  });

  it("maps a venue to a theatre with region, town and coordinates", () => {
    const venues = parseVenueCandidates(fixture("webtic-direct/locals.json"));

    expect(venues.find((venue) => venue.slug === MERLATA)).toEqual({
      slug: MERLATA,
      name: "Notorious Cascina Merlata",
      city: "Milano",
      province: "Milano",
      region: "Lombardia",
      isLuxe: false,
      screens: [],
      lat: 45.5111134,
      lon: 9.0989731,
      chain: "webtic",
    });
    expect(venues.find((venue) => venue.slug === "webtic-5848")).toMatchObject({ name: "Notorious Cinemas Ferrara", region: "Emilia Romagna", lat: null, lon: null });
  });

  it("keeps an Eplanet cinema that no title of the list points to", () => {
    const local = (LocalId: number, Description: string) => ({ LocalId, Description, District: "Siracusa", DistrictAbbreviation: "SR", Town: "Siracusa", Latitude: null, Longitude: null });
    const venues = parseVenueCandidates({
      userdata: { StatusOk: true },
      DS: { LocalsTitles: { Locals: { "5637": local(5637, "EPLANET VASQUEZ"), "5640": local(5640, "Eplanet Le Vigne"), "9": local(9, "TEATRO VASQUEZ") }, Titles: [] } },
    });

    expect(venues.map((venue) => venue.slug)).toEqual(["webtic-5640", "webtic-5637"]);
  });

  it("rejects a refused or malformed answer", () => {
    expect(() => parseVenueCandidates(fixture("webtic-direct/scheduling-dead.json"))).toThrow(WebticError);
    expect(() => parseVenueCandidates({ DS: {} })).toThrow(ApiShapeError);
    expect(() => parseVenueCandidates({ userdata: { StatusOk: true }, DS: { LocalsTitles: "x" } })).toThrow(ApiShapeError);
  });

  it("tolerates broken entries and writes a lowercase town with capitals", () => {
    const venues = parseVenueCandidates({
      userdata: { StatusOk: true },
      DS: {
        LocalsTitles: {
          Locals: {
            "1": { LocalId: 1, Description: "CINEMA  PARIS", District: "", DistrictAbbreviation: "", Town: "sant'agata li battiati", Latitude: "abc", Longitude: "9" },
            "2": { LocalId: "x" },
            "3": null,
          },
          Titles: [{ Category: "DRAMMA", Locals: "bad" }, "x"],
        },
      },
    });

    expect(venues).toEqual([
      { slug: "webtic-1", name: "Cinema Paris", city: "Sant'Agata Li Battiati", province: null, region: null, isLuxe: false, screens: [], lat: null, lon: null, chain: "webtic" },
    ]);
  });

  it("keeps a venue a film points to, whatever its name, and not one with stage shows only", () => {
    const venues = parseVenueCandidates(
      locals({ "1": venue(1, { Description: "Sala Parrocchiale" }), "2": venue(2, { Description: "Auditorium Verdi" }) }, [
        { Category: "Drammatico", Locals: [{ LocalId: 1 }] },
        { Category: " teatro ", Locals: [{ LocalId: 2 }] },
      ]),
    );

    expect(venues.map((theatre) => theatre.slug)).toEqual(["webtic-1"]);
  });

  it("writes the town with capitals only when Webtic sends it all in one case", () => {
    const venues = parseVenueCandidates(locals({ "1": venue(1, { Town: "SAN GIOVANNI LUPATOTO" }), "2": venue(2, { Town: "Reggio nell'Emilia" }) }));

    expect(Object.fromEntries(venues.map((theatre) => [theatre.slug, theatre.city]))).toEqual({ "webtic-1": "San Giovanni Lupatoto", "webtic-2": "Reggio nell'Emilia" });
  });

  it("keeps the coordinates up to the poles and the antimeridian, and drops both when one is wrong", () => {
    const venues = parseVenueCandidates(
      locals({
        "1": venue(1, { Latitude: 90, Longitude: -180 }),
        "2": venue(2, { Latitude: "91", Longitude: "9" }),
        "3": venue(3, { Latitude: "45.4", Longitude: "181" }),
      }),
    );

    expect(venues.map((theatre) => [theatre.slug, theatre.lat, theatre.lon])).toEqual([
      ["webtic-1", 90, -180],
      ["webtic-2", null, null],
      ["webtic-3", null, null],
    ]);
  });
});

describe("parseTitle", () => {
  it("drops the language tag in brackets and the preview suffix", () => {
    expect(parseTitle("(Film In Inglese) Primetime")).toEqual({ title: "Primetime", slug: "primetime", edition: null });
    expect(parseTitle("(Lingua Orig) Avengers: Doomsday")).toEqual({ title: "Avengers: Doomsday", slug: "avengers-doomsday", edition: null });
    expect(parseTitle("Dune - Parte Tre Anteprima")).toEqual({ title: "Dune - Parte Tre", slug: "dune-parte-tre", edition: null });
  });

  it("reads the Infinity Vision edition from the title", () => {
    expect(parseTitle("Avengers: Doomsday Infinity Vision")).toEqual({ title: "Avengers: Doomsday", slug: "avengers-doomsday", edition: "INFINITY VISION" });
  });

  it("keeps a title that would become empty", () => {
    expect(parseTitle("(Kor) Anteprima").title).toBe("Anteprima");
    expect(parseTitle("(Kor)").title).toBe("(Kor)");
    expect(parseTitle(" (Kor) ").title).toBe("(Kor)");
    expect(parseTitle("Fast & Furious - 25° Anniversario").slug).toBe("fast-furious-25-anniversario");
  });
});

describe("parseScheduling", () => {
  it("files the showings by cinema day, so the 00:10 of the 16th counts for the 15th", () => {
    const programming = merlata();
    const late = programming.get("2026-12-15")?.find((showing) => showing.key === "5779-52182");

    expect(late).toMatchObject({ day: "2026-12-15", startsAt: "2026-12-16T00:10:00", time: "00:10" });
  });

  it("reads a showing with the purchase link, the poster and the duration", () => {
    const dune = all().find((showing) => showing.key === "5779-51133");

    expect(dune).toEqual({
      key: "5779-51133",
      theatreSlug: MERLATA,
      movie: { slug: "dune-parte-tre", title: "Dune - Parte Tre", poster: "https://secure.webtic.it/api/HandlerLocandinaEx.ashx?idcinema=5779&idevento=1223&i=jpg-m&t=090920261302" },
      format: "2D",
      formatGroup: "2D",
      language: "ITA",
      day: "2026-12-15",
      startsAt: "2026-12-15T21:00:00",
      time: "21:00",
      room: "SALA 1",
      durationMinutes: 140,
      cartUrl: "https://secure.webtic.it/angwt/webtic.aspx?lid=5779&lng=it#/shoppingmode/it/0/5779/1223/51133",
    });
  });

  it("reads the language from the event properties", () => {
    const languages = new Map(all().map((showing) => [showing.cartUrl.split("/").at(-2), showing.language]));

    expect(languages.get("1337")).toBe("ENG");
    expect(languages.get("1343")).toBe("KOR");
    expect(languages.get("1291")).toBe("ITA");
  });

  it("gives the Infinity Vision titles an edition, so the hunt format picks only them", () => {
    const vision = filterShowings(all(), { movieSlugs: ["avengers-doomsday"], formats: ["INFINITY VISION"] }, NOW);

    expect(new Set(vision.map((showing) => showing.cartUrl.split("/").at(-2)))).toEqual(new Set(["1289"]));
    expect(vision[0]).toMatchObject({ format: "2D - INFINITY VISION", formatGroup: "2D" });
    expect(filterShowings(all(), { movieSlugs: ["avengers-doomsday"], formats: ["2D"] }, NOW)).toHaveLength(11);
  });

  it("keeps only the films and drops plays and concerts", () => {
    const showings = [...parseScheduling(fixture("webtic-direct/scheduling-5851.json"), "webtic-5851").values()].flat();

    expect(new Set(showings.map((showing) => showing.movie.title))).toEqual(new Set(["Fammi Il Piacere"]));
  });

  it("skips broken events, days and showings and defaults the format", () => {
    const programming = parseScheduling(
      {
        userdata: { StatusOk: true },
        DS: {
          Scheduling: {
            LocalId: 9,
            Events: [
              null,
              { EventId: 1, Title: "Film 3D", Type: "cinema", Is3D: true, Duration: null, Picture: "http://x/y.jpg", Days: [{ Day: "bad", Performances: [] }, { Day: "2026-11-02T00:00:00", Performances: [{ PerformanceId: 4, Time: "9:05", ScreenName: " SALA  A ", StartTime: "2026-11-02T09:05:00" }, { PerformanceId: 5 }] }] },
              { EventId: 2, Title: "Film", Type: "CINEMA", Picture: "", EventProperties: [{ EventProperty: "O.V." }], Days: [{ Day: "2026-11-02T00:00:00", Performances: [{ PerformanceId: 6, Time: "21:00", StartTime: "2026-11-02T21:00:00" }] }] },
            ],
          },
        },
      },
      "webtic-9",
    );
    const [first, second] = programming.get("2026-11-02") ?? [];

    expect(first).toMatchObject({ key: "9-4", format: "3D", time: "09:05", room: "SALA A", durationMinutes: null, movie: { poster: null }, language: "ITA" });
    expect(second).toMatchObject({ key: "9-6", format: "2D", language: null, room: "", movie: { poster: null } });
  });

  it("gives a film without Latin letters a slug of its own", () => {
    const programming = parseScheduling(
      { userdata: { StatusOk: true }, DS: { Scheduling: { LocalId: 9, Events: [{ EventId: 77, Title: "君の名は", Type: "CINEMA", Days: [{ Day: "2026-11-02T00:00:00", Performances: [{ PerformanceId: 1, Time: "21:00", StartTime: "2026-11-02T21:00:00" }] }] }] } } },
      "webtic-9",
    );

    expect(programming.get("2026-11-02")?.[0]?.movie.slug).toBe("film-77");
  });

  it("trims the type, the language, the screen, the duration and the poster, and skips a day that is not a date", () => {
    const event = (EventId: number, fields: Record<string, unknown>) => ({ EventId, Title: `Film ${EventId}`, Type: "CINEMA", Days: [{ Day: "2026-11-02T00:00:00", Performances: [performanceOn(EventId, "2026-11-02")] }], ...fields });
    const programming = parseScheduling(
      scheduling([
        event(1, {
          Type: " Cinema ",
          Duration: " 1:45 ",
          Picture: " locandine/1.jpg ",
          EventProperties: [
            { EventProperty: " en ", EventPropertyCategory: "LANGUAGE" },
            { EventProperty: " imax ", EventPropertyCategory: "SCREEN" },
          ],
        }),
        event(2, { Duration: "123:45", Picture: "   " }),
        event(3, { Duration: "1:450", Picture: "/locandine/3.jpg" }),
        event(4, { Picture: "locandine/dune:parte-tre.jpg" }),
        event(5, { Days: [{ Day: "02/11/2026", Performances: [performanceOn(5, "2026-11-02")] }] }),
      ]),
      "webtic-9",
    );

    expect([...programming.keys()]).toEqual(["2026-11-02"]);
    expect((programming.get("2026-11-02") ?? []).map((showing) => [showing.key, showing.formatGroup, showing.language, showing.durationMinutes, showing.movie.poster])).toEqual([
      ["9-1", "IMAX", "ENG", 105, "https://secure.webtic.it/api/locandine/1.jpg"],
      ["9-2", "2D", "ITA", null, null],
      ["9-3", "2D", "ITA", null, null],
      ["9-4", "2D", "ITA", null, "https://secure.webtic.it/api/locandine/dune:parte-tre.jpg"],
    ]);
  });

  it("rejects a cinema that Webtic refuses", () => {
    expect(() => parseScheduling(fixture("webtic-direct/scheduling-dead.json"), MERLATA)).toThrow(WebticError);
  });
});

describe("moviesOf", () => {
  it("joins the formats and the dates of a film across its titles", () => {
    const avengers = moviesOf(merlata()).find((movie) => movie.slug === "avengers-doomsday");

    expect(avengers).toMatchObject({ title: "Avengers: Doomsday", firstDay: "2026-12-15", lastDay: "2026-12-17", formats: ["2D", "INFINITY VISION"] });
    expect(moviesOf(merlata()).map((movie) => movie.slug)).toEqual(["avengers-doomsday", "dune-parte-tre", "primetime", "stray-kids-wt-run-it-live-view"]);
  });

  it("takes the first and the last day in any order, the first poster it meets and a screen format with a dash", () => {
    const programming = parseScheduling(
      scheduling([
        {
          EventId: 1,
          Title: "Dune",
          Type: "CINEMA",
          Days: [
            { Day: "2026-11-03T00:00:00", Performances: [performanceOn(1, "2026-11-03")] },
            { Day: "2026-11-01T00:00:00", Performances: [performanceOn(2, "2026-11-01")] },
            { Day: "2026-11-02T00:00:00", Performances: [performanceOn(3, "2026-11-02")] },
          ],
        },
        { EventId: 2, Title: "Dune", Type: "CINEMA", Picture: "locandine/2.jpg", EventProperties: [{ EventProperty: "IMAX - LASER", EventPropertyCategory: "SCREEN" }], Days: [{ Day: "2026-11-02T00:00:00", Performances: [performanceOn(4, "2026-11-02")] }] },
        { EventId: 3, Title: "Dune", Type: "CINEMA", Picture: "locandine/3.jpg", Days: [{ Day: "2026-11-02T00:00:00", Performances: [performanceOn(5, "2026-11-02")] }] },
      ]),
      "webtic-9",
    );

    expect(moviesOf(programming)).toEqual([
      { slug: "dune", title: "Dune", poster: "https://secure.webtic.it/api/locandine/2.jpg", firstDay: "2026-11-01", lastDay: "2026-11-03", formats: ["2D", "IMAX - LASER"] },
    ]);
  });
});

describe("seats", () => {
  it("reads the performance without a price when it has no tickets", () => {
    expect(parsePerformanceInfo(fixture("webtic-direct/performance-5779-51133.json"))).toEqual({
      key: "5779-51133",
      hallKey: "5779-233",
      eventRef: "1223",
      screenName: "SALA 1",
      startTime: "2026-12-15T21:00:00",
      title: "Dune - Parte Tre",
      priceFrom: null,
      priceTiers: [],
      priceReductions: [],
    });
  });

  it("reads the full price of each sector of the IMAX hall in Verona, in cents, without the free and the wheelchair ones", () => {
    const info = parsePerformanceInfo(fixture("webtic-direct/tickets-5116-577556.json"));

    expect(info).toMatchObject({ key: "5116-577556", hallKey: "5116-2", eventRef: "9803", screenName: "SALA 1 IMAX", title: "Dune - Parte Tre Sala Imax", priceFrom: 11.9 });
    expect(info.priceTiers).toEqual([
      { sector: "SA", name: "Classic", price: 11.9 },
      { sector: "MA", name: "Classic plus", price: 14.9 },
      { sector: "PT", name: "Classic premium", price: 16.9 },
    ]);
  });

  it("takes the name of a sector from its prices when the sector carries only its code", () => {
    const sector = (id: string, name: string, prices: Array<{ name: string; total: number }>) => ({
      SectorId: id,
      SectorName: name,
      Prices: prices.map((price) => ({ SectorName: price.name, PriceType: 1, TotalPrice: price.total, PriceDescription: "Intero WEB" })),
    });
    const json = {
      userdata: { StatusOk: true },
      DS: {
        Performance: {
          LocalId: 5779,
          EventId: 1,
          PerformanceId: 2,
          ScreenId: 3,
          Screen: "SALA 1",
          StartTime: "2026-12-15T21:00:00",
          Title: "Dune",
          Tickets: { Sectors: [sector("PT", "PT", [{ name: "PLATEA", total: 10.7 }]), sector("GA", "GA", [{ name: "", total: 12 }]), sector("OM", "OM", [{ name: "OMAGGIO", total: 0 }])] },
        },
      },
    };

    expect(parsePerformanceInfo(json).priceTiers).toEqual([
      { sector: "PT", name: "Platea", price: 10.7 },
      { sector: "GA", name: "", price: 12 },
    ]);
  });

  it("keeps the cheapest of the sectors with one code, drops a sector without a code and names a VIP sector", () => {
    const price = (TotalPrice: number, PriceDescription = "Intero WEB") => ({ PriceType: 1, TotalPrice, PriceDescription });
    const json = {
      userdata: { StatusOk: true },
      DS: {
        Performance: {
          LocalId: 5779,
          EventId: 1,
          PerformanceId: 2,
          ScreenId: 3,
          Screen: "SALA 1",
          StartTime: "2026-12-15T21:00:00",
          Title: "Dune",
          Tickets: {
            Sectors: [
              { SectorId: "PT", SectorName: "Galleria", Prices: [price(12)] },
              { SectorId: "PT", SectorName: "Platea", Prices: [price(9)] },
              { SectorId: "PT", SectorName: "Poltrone", Prices: [price(9)] },
              { SectorId: "PT", SectorName: "Loggia", Prices: [price(15)] },
              { SectorName: "Senza codice", Prices: [price(5)] },
              { SectorId: "VP", Prices: [price(20), price(18, "Poltrona VIP")] },
            ],
          },
        },
      },
    };

    expect(parsePerformanceInfo(json).priceTiers).toEqual([
      { sector: "PT", name: "Platea", price: 9 },
      { sector: "VP", name: "VIP", price: 20 },
    ]);
  });

  it("reads the map with the same axis as UCI: row A is Row 2", () => {
    const hall = parseMap(fixture("webtic-direct/map-5779-233.json"), 5779, 233, 1);

    expect(hall.seats).toHaveLength(188);
    expect(hall.seats[0]).toEqual({ id: "A/24", rowLabel: "A", number: 24, row: 2, column: 2, sector: "PT", type: "STANDARD" });
    expect(hall).toMatchObject({ key: "5779-233", fetchedAt: 1 });
  });

  it("refuses a map without seats", () => {
    expect(() => parseMap({ userdata: { StatusOk: true }, DS: { MapSeats: { posti: [{ idposto: "" }] } } }, 1, 1, 1)).toThrow(ApiShapeError);
  });

  it("reads sold and blocked seats", () => {
    const occupancy = parseDirectOccupancy(fixture("webtic-direct/occupancy-5779-51133.json"), 5779, 51133);
    const statuses = Object.values(occupancy.taken);

    expect(statuses.filter((status) => status === "sold")).toHaveLength(47);
    expect(statuses.filter((status) => status === "blocked")).toHaveLength(3);
    expect(parseDirectOccupancy({ userdata: { StatusOk: true }, DS: { Occupancy: { posti: [{ idposto: "A/1", status: "ALTRO" }] } } }, 1, 2).taken).toEqual({ "A/1": "other" });
  });
});

const malformed: [string, unknown][] = [
  ["null", null],
  ["empty object", {}],
  ["html string", "<html><body>Bad gateway</body></html>"],
  ["number", 42],
  ["array", []],
  ["userdata without StatusOk", { DS: {}, userdata: {} }],
  ["StatusOk of wrong type", { DS: {}, userdata: { StatusOk: "yes" } }],
  ["missing DS", { userdata: { StatusOk: true, ReasonCode: 0 } }],
  ["null DS", { DS: null, userdata: { StatusOk: true } }],
];

describe("direct parsers on the fixtures of the UCI cinemas", () => {
  const performances = [
    { localId: 5116, performanceId: 575978, screenId: 2 },
    { localId: 5116, performanceId: 576749, screenId: 14 },
    { localId: 5116, performanceId: 576820, screenId: 4 },
    { localId: 5124, performanceId: 536257, screenId: 69 },
  ];

  it.each(performances)("parses the performance $localId-$performanceId", ({ localId, performanceId, screenId }) => {
    const info = parsePerformanceInfo(fixture(`webtic-direct/tickets-${localId}-${performanceId}.json`));
    expect(info.key).toBe(`${localId}-${performanceId}`);
    expect(info.hallKey).toBe(`${localId}-${screenId}`);
    expect(info.startTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(info.title.length).toBeGreaterThan(0);
    expect(info.priceFrom).not.toBeNull();
  });

  it("parses the Dune IMAX performance", () => {
    expect(parsePerformanceInfo(fixture("webtic-direct/tickets-5116-575978.json"))).toEqual({
      key: "5116-575978",
      hallKey: "5116-2",
      eventRef: "9803",
      screenName: "SALA 1 IMAX",
      startTime: "2026-12-15T20:30:00",
      title: "Dune - Parte Tre Sala Imax",
      priceFrom: 14.9,
      priceTiers: [{ sector: "PT", name: "Normale", price: 14.9 }],
      priceReductions: [
        { name: "Over65", price: 11.5, varies: false },
        { name: "Under11", price: 11.5, varies: false },
      ],
    });
  });

  it("takes the lowest price across sectors", () => {
    expect(parsePerformanceInfo(fixture("webtic-direct/tickets-5116-576749.json")).priceFrom).toBe(12.9);
    expect(parsePerformanceInfo(fixture("webtic-direct/tickets-5116-576820.json")).priceFrom).toBe(10.9);
  });

  it.each([
    { localId: 5116, screenId: 2, seats: 236, sectors: { PT: 232, UN: 4 } },
    { localId: 5116, screenId: 14, seats: 282, sectors: { PT: 244, HA: 36, UN: 2 } },
    { localId: 5116, screenId: 4, seats: 154, sectors: { PT: 124, HA: 28, UN: 2 } },
    { localId: 5124, screenId: 69, seats: 138, sectors: { PT: 136, UN: 2 } },
  ])("parses the map $localId-$screenId", ({ localId, screenId, seats, sectors }) => {
    const hall = parseMap(fixture(`webtic-direct/map-${localId}-${screenId}.json`), localId, screenId, 123);
    expect(hall.key).toBe(`${localId}-${screenId}`);
    expect(hall.seats).toHaveLength(seats);
    expect(hall.fetchedAt).toBe(123);
    const bySector: Record<string, number> = {};
    for (const seat of hall.seats) bySector[seat.sector] = (bySector[seat.sector] ?? 0) + 1;
    expect(bySector).toEqual(sectors);
    expect(new Set(hall.seats.map((seat) => seat.id)).size).toBe(seats);
  });

  it("maps the seat fields of the IMAX hall", () => {
    expect(parseMap(fixture("webtic-direct/map-5116-2.json"), 5116, 2, 0).seats[0]).toEqual({ id: "A/1", rowLabel: "A", number: 1, row: 2, column: 2, sector: "PT", type: "STANDARD" });
  });

  it("keeps the seat types of the Infinity Vision hall", () => {
    const types = new Set(parseMap(fixture("webtic-direct/map-5116-14.json"), 5116, 14, 0).seats.map((seat) => seat.type));
    expect([...types].sort()).toEqual(["DISABILE", "RISERVATO", "STANDARD"]);
  });

  it("counts sold and blocked seats for Dune IMAX", () => {
    const occupancy = parseDirectOccupancy(fixture("webtic-direct/occupancy-5116-575978.json"), 5116, 575978);
    const statuses = Object.values(occupancy.taken);
    expect(occupancy.key).toBe("5116-575978");
    expect(statuses).toHaveLength(192);
    expect(statuses.filter((status) => status === "blocked")).toHaveLength(8);
    expect(statuses.filter((status) => status === "sold")).toHaveLength(184);
  });

  it.each([
    [5116, 576749, 78, 5],
    [5116, 576820, 11, 4],
    [5124, 536257, 8, 4],
  ])("parses the occupancy %s-%s", (localId, performanceId, total, blocked) => {
    const statuses = Object.values(parseDirectOccupancy(fixture(`webtic-direct/occupancy-${localId}-${performanceId}.json`), localId, performanceId).taken);
    expect(statuses).toHaveLength(total);
    expect(statuses.filter((status) => status === "blocked")).toHaveLength(blocked);
  });

  it("maps sold, blocked and unknown statuses", () => {
    const json = { userdata: { StatusOk: true }, DS: { Occupancy: { posti: [{ idposto: "A/1", status: "ACQUISTO" }, { idposto: "A/2", status: "BLOCCATO" }, { idposto: "A/3", status: "PRENOTATO" }] } } };
    expect(parseDirectOccupancy(json, 1, 2).taken).toEqual({ "A/1": "sold", "A/2": "blocked", "A/3": "other" });
  });
});

describe("what the direct parsers refuse", () => {
  const parsers: Array<[string, (json: unknown) => unknown]> = [
    ["performance", parsePerformanceInfo],
    ["map", (json) => parseMap(json, 1, 2, 0)],
    ["occupancy", (json) => parseDirectOccupancy(json, 1, 2)],
  ];

  describe.each(parsers)("%s", (_name, parse) => {
    it.each(malformed)("rejects %s with ApiShapeError", (_case, json) => {
      expect(() => parse(json)).toThrow(ApiShapeError);
    });

    it("throws ApiShapeError with source webtic", () => {
      try {
        parse(null);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(ApiShapeError);
        expect((error as ApiShapeError).source).toBe("webtic");
      }
    });

    it("throws WebticError with the reason code and the message when StatusOk is false", () => {
      try {
        parse({ DS: null, userdata: { StatusOk: false, Message: "Spettacolo non trovato", ReasonCode: 404 } });
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(WebticError);
        expect((error as WebticError).reasonCode).toBe(404);
        expect((error as WebticError).message).toBe("Spettacolo non trovato");
      }
    });

    it("tolerates a missing message and reason code", () => {
      try {
        parse({ userdata: { StatusOk: false } });
        expect.unreachable();
      } catch (error) {
        expect((error as WebticError).reasonCode).toBeNull();
        expect((error as WebticError).message).toBe("");
      }
    });
  });

  it("refuses a performance with wrongly typed fields", () => {
    const json = structuredClone(fixture("webtic-direct/tickets-5116-575978.json")) as { DS: { Performance: Record<string, unknown> } };
    json.DS.Performance["ScreenId"] = "2";
    expect(() => parsePerformanceInfo(json)).toThrow(ApiShapeError);
  });

  it("refuses a map whose seats are not an array", () => {
    expect(() => parseMap({ userdata: { StatusOk: true }, DS: { MapSeats: { posti: "none" } } }, 1, 2, 0)).toThrow(ApiShapeError);
  });

  it("refuses a map whose seats all have wrongly typed fields", () => {
    const seat = { idposto: "A/1", tipologia: "STANDARD", settore: "PT", fila: "2", colonna: 2 };
    expect(() => parseMap({ userdata: { StatusOk: true }, DS: { MapSeats: { posti: [seat] } } }, 1, 2, 0)).toThrow(ApiShapeError);
  });

  it("refuses an empty map and a seat outside any real hall", () => {
    const seat = { idposto: "A/1", tipologia: "STANDARD", settore: "PT", fila: 2, colonna: 2 };
    const map = (posti: unknown[]) => ({ userdata: { StatusOk: true }, DS: { MapSeats: { posti } } });
    expect(() => parseMap(map([]), 1, 2, 0)).toThrow("no seats");
    expect(() => parseMap(map([{ ...seat, colonna: 1001 }]), 1, 2, 0)).toThrow("Column");
    expect(() => parseMap(map([{ ...seat, colonna: -1 }]), 1, 2, 0)).toThrow("Column");
    expect(() => parseMap(map([{ ...seat, fila: -1 }]), 1, 2, 0)).toThrow("Row");
    expect(() => parseMap(map([{ ...seat, fila: 1001 }]), 1, 2, 0)).toThrow("Row");
    expect(parseMap(map([{ ...seat, colonna: 1000, fila: 0 }, { ...seat, idposto: "A/2", colonna: 0, fila: 1000 }]), 1, 2, 0).seats).toHaveLength(2);
  });

  it("refuses an occupancy whose seats are not an array", () => {
    expect(() => parseDirectOccupancy({ userdata: { StatusOk: true }, DS: { Occupancy: { posti: {} } } }, 1, 2)).toThrow(ApiShapeError);
  });

  it("passes the server errors of the transport on", async () => {
    const answers: unknown[] = [{ DS: null, userdata: { StatusOk: false, Message: "no", ReasonCode: 7 } }, "<html></html>"];
    const http: HttpClient = { getJson: () => Promise.resolve(answers[0]), postJson: () => Promise.resolve(answers[1]) };
    const { seats } = createWebticDirectClient(http);
    await expect(seats.performance(5116, 575978)).rejects.toMatchObject({ reasonCode: 7 });
    await expect(seats.occupancy(5116, 575978)).rejects.toThrow(ApiShapeError);
  });
});

describe("slugs and links", () => {
  it("turns a LocalId into a slug and back", () => {
    expect(webticSlug(5779)).toBe(MERLATA);
    expect(localIdOfSlug(MERLATA)).toBe(5779);
    expect(localIdOfSlug("uci-cinemas-verona")).toBeNull();
    expect(localIdOfSlug("webtic-007")).toBeNull();
    expect(localIdOfSlug("webtic-0")).toBeNull();
    expect(webticCartUrl(1, 2, 3)).toBe("https://secure.webtic.it/angwt/webtic.aspx?lid=1&lng=it#/shoppingmode/it/0/1/2/3");
  });

  it("knows the region of every province abbreviation it meets", () => {
    expect(regionOfProvince("mi ")).toBe("Lombardia");
    expect(regionOfProvince("SU")).toBe("Sardegna");
    expect(regionOfPostalCode("65015")).toBe("Abruzzo");
    expect(regionOfPostalCode("16128")).toBe("Liguria");
    expect(regionOfPostalCode("00100")).toBe("Lazio");
    expect(regionOfPostalCode("49000")).toBeNull();
    expect(regionOfPostalCode("1234")).toBeNull();
    expect(regionOfProvince("00")).toBeNull();
  });
});

describe("createWebticDirectClient", () => {
  function client() {
    const world = createFakeWorld();
    const http = createHttpClient({ allowedHosts: ["secure.webtic.it"], userAgent: "test", fetch: world.fetch });
    return { world, direct: createWebticDirectClient(http) };
  }

  it("reads venues, programming, performance, map and occupancy from the public API", async () => {
    const { world, direct } = client();

    expect(await direct.venueCandidates()).toHaveLength(4);
    expect((await direct.scheduling(5779)).get("2026-12-15")).toHaveLength(4);
    expect((await direct.seats.performance(5779, 51133)).hallKey).toBe("5779-233");
    expect((await direct.seats.screen(5779, 233, 5)).seats).toHaveLength(188);
    expect(Object.keys((await direct.seats.occupancy(5779, 51133)).taken)).toHaveLength(50);
    expect(world.requests).toEqual([
      "GET secure.webtic.it/api/wtjsonservices.ashx",
      "GET secure.webtic.it/api/wtjsonservices.ashx",
      "GET secure.webtic.it/api/wtjsonservices.ashx",
      "POST secure.webtic.it/api/wtjsonservices.ashx",
      "POST secure.webtic.it/api/wtjsonservices.ashx",
    ]);
    expect(world.webticCalls).toEqual(["getLocalsTitles", "getFullScheduling", "getPurchaseTicketsInfo", "getMapSeats", "getOccupancy"]);
  });

  it("refuses ids that are not positive integers before calling", async () => {
    const { world, direct } = client();

    await expect(direct.scheduling(0)).rejects.toThrow(ApiShapeError);
    await expect(direct.seats.performance(5779, -1)).rejects.toThrow(ApiShapeError);
    await expect(direct.seats.occupancy(1.5, 1)).rejects.toThrow(ApiShapeError);
    await expect(direct.seats.screen(5779, 0, 1)).rejects.toThrow(ApiShapeError);
    expect(world.requests).toEqual([]);
  });
});
