import { describe, expect, it } from "vitest";
import { copy } from "../src/copy.js";
import { parseSeats } from "../src/circuits/the-space.js";
import { romeMidnight, romeMidnightsBetween } from "../src/dates.js";
import { formatDayTime, formatTier } from "../src/format.js";
import { HALL_PALETTE, TIER_PALETTE, hallLegend, renderHallSvg } from "../src/hall-svg.js";
import { renderTrendSvg } from "../src/chart-svg.js";
import { analyzeSeats, DEFAULT_SELLABLE_TYPES } from "../src/seats.js";
import type { SeatRule } from "../src/types.js";
import { parseDirectOccupancy, parseMap, parsePerformanceInfo } from "../src/webtic-direct.js";
import { priceReductions, priceTiers, sectorPriceSchema } from "../src/webtic.js";
import { fixture } from "./support/fake-world.js";

const rule: SeatRule = { zone: { kind: "relative", rowsFromPercent: 40, rowsToPercent: 85, centerPercent: 60 }, together: 2, sellableTypes: DEFAULT_SELLABLE_TYPES };
const plain = (text: string): string => text.replaceAll(" ", " ");

const sector = (id: string, ...prices: Array<[description: string | null, type: number, total: number]>) =>
  sectorPriceSchema.parse({ SectorId: id, SectorName: id, Prices: prices.map(([PriceDescription, PriceType, TotalPrice]) => ({ PriceDescription, PriceType, TotalPrice })) });

describe("price tiers of a showing", () => {
  it("reads name and full price of each sector in the Infinity Vision hall in Verona", () => {
    expect(parsePerformanceInfo(fixture("webtic-direct/tickets-5116-576749.json")).priceTiers).toEqual([
      { sector: "PT", name: "Normale", price: 12.9 },
      { sector: "HA", name: "Vip", price: 13.9 },
    ]);
  });

  it("names a sector VIP from its tickets when the sector has no name, and leaves the other with the price alone", () => {
    const tiers = parsePerformanceInfo(fixture("webtic-direct/tickets-5116-576820.json")).priceTiers ?? [];

    expect(tiers).toEqual([
      { sector: "PT", name: "", price: 10.9 },
      { sector: "HA", name: "VIP", price: 11.9 },
    ]);
    expect(tiers.map((tier) => plain(formatTier(tier)))).toEqual(["10,90 €", "VIP 11,90 €"]);
  });

  it("reads the four areas on sale at The Space, without the one for wheelchairs and without names that are colours", () => {
    const tiers = parseSeats(fixture("space/seats-1028-58489.json")).priceTiers;

    expect(tiers.map((tier) => plain(formatTier(tier)))).toEqual(["4,70 €", "9,20 €", "12,20 €", "Vip 14,20 €"]);
  });

  it("takes as full price the highest one marked as full, in any order, and the highest of all when none is marked", () => {
    const price = (...prices: Array<[description: string | null, type: number, total: number]>) => priceTiers([sector("PT", ...prices)]).map((tier) => tier.price);

    expect(price(["BAMBINO", 1, 8], ["INTERO", 1, 13.2], ["UNDER 18", 1, 9], ["SUPPLEMENTO", 2, 15])).toEqual([13.2]);
    expect(price(["RIDOTTO", 2, 6], ["UNICO", 2, 7.5], ["OMAGGIO", 2, 0])).toEqual([7.5]);
    expect(price(["OMAGGIO", 1, 0])).toEqual([]);
  });

  it("reads the name of a sector without the spaces around it, and does not take its code for a name", () => {
    const name = (SectorId: string, SectorName: string | null, ofThePrice: string | null = null) =>
      priceTiers([sectorPriceSchema.parse({ SectorId, SectorName, Prices: [{ PriceType: 1, TotalPrice: 9, SectorName: ofThePrice }] })]).map((tier) => tier.name);

    expect(name("PT", "  PLATEA ")).toEqual(["Platea"]);
    expect(name("PT ", "PT")).toEqual([""]);
    expect(name("PT", "PT", " GALLERIA ")).toEqual(["Galleria"]);
    expect(name("PT", "  ", "  ")).toEqual([""]);
  });
});

describe("reduced prices of a showing", () => {
  const names = (...prices: Array<[description: string | null, type: number, total: number]>) => priceReductions([sector("PT", ...prices)]).map((reduction) => reduction.name);

  it("gives the lowest price of a reduction that changes with the sector", () => {
    expect(parsePerformanceInfo(fixture("webtic-direct/tickets-5116-577556.json")).priceReductions).toEqual([
      { name: "Over65", price: 10.9, varies: true },
      { name: "Under11", price: 10.9, varies: true },
    ]);
  });

  it("takes as reduced every price under the full one, also when the cinema marks it as full", () => {
    expect(priceReductions([sector("PT", ["INTERO", 1, 13.2], ["BAMBINO", 1, 11.2], ["RIDOTTO", 2, 11.2], ["OMAGGIO", 2, 0], ["SUPPLEMENTO", 2, 15])])).toEqual([
      { name: "Bambino", price: 11.2, varies: false },
      { name: "Ridotto", price: 11.2, varies: false },
    ]);
  });

  it("leaves out the prices of another tariff when the ones of the full price are there", () => {
    const prices = priceReductions([
      sector("PT", ["Top Intero WEB", 1, 13.9], ["Top Under11 WEB", 2, 12.9], ["Top myUCI Kids", 5, 8.7], ["Top myUCI Kids WEB", 5, 9.9], ["myUCI Kids", 5, 7.7], ["myUCI Kids WEB", 5, 8.9]),
    ]);

    expect(prices).toEqual([
      { name: "myUCI Kids", price: 9.9, varies: false },
      { name: "Under11", price: 12.9, varies: false },
    ]);
  });

  it("cleans the name of a reduction from the words of the sale and the signs left around it", () => {
    expect(names(["INTERO", 1, 10], ["WEB - RIDOTTO -- ", 2, 7])).toEqual(["Ridotto"]);
  });

  it("keeps the prices of another tariff when there are no others", () => {
    expect(priceReductions([sector("PT", ["INTERO WEB", 1, 9], ["UNDER 12", 2, 6])])).toEqual([{ name: "Under 12", price: 6, varies: false }]);
  });

  it("cleans the names of the words of the sale and of the capitals", () => {
    expect(names(["INTERO WEB", 1, 9], ["RIDOTTO WEB: UNDER 9 E OVER 65", 2, 7])).toEqual(["Ridotto: under 9 e over 65"]);
    expect(names(["INTERO - WEB", 1, 9], ["RID OVER65-UNDER13-MILIT - WEB", 2, 7])).toEqual(["Rid over65-under13-milit"]);
    expect(names(["INTERO A", 1, 9], ["RID. UNIVERSITARI", 2, 7])).toEqual(["Rid. universitari"]);
  });

  it("skips a reduction without a name and a sector without a full price above it", () => {
    expect(names(["INTERO WEB", 1, 9], ["WEB", 2, 7], [null, 2, 6])).toEqual([]);
    expect(names(["RIDOTTO WEB", 2, 6])).toEqual([]);
    expect(names()).toEqual([]);
  });
});

describe("hall with more than one price", () => {
  const hall = parseMap(fixture("webtic-direct/map-5116-14.json"), 5116, 14, 0);
  const occupancy = parseDirectOccupancy(fixture("webtic-direct/occupancy-5116-576749.json"), 5116, 576749);
  const tiers = parsePerformanceInfo(fixture("webtic-direct/tickets-5116-576749.json")).priceTiers ?? [];
  const draw = (theme: "dark" | "light", shown = tiers, compact = false) =>
    renderHallSvg(hall, occupancy, analyzeSeats(hall, occupancy, rule), rule, { title: "Avengers", subtitle: "SALA 07 XL", labels: copy.hall.labels, formatTier, theme, tiers: shown, compact });
  const filled = (svg: string, color: string): number => [...svg.matchAll(new RegExp(`<rect data-seat="[^"]*"[^>]*fill="${color}"`, "g"))].length;

  it("paints the free VIP seats in their own colour and lists both prices in the legend", () => {
    const svg = draw("dark");
    const freeVip = hall.seats.filter((seat) => seat.sector === "HA" && seat.type === "STANDARD" && occupancy.taken[seat.id] === undefined).length;

    expect(hall.seats.filter((seat) => seat.sector === "HA")).toHaveLength(36);
    expect(freeVip).toBeGreaterThan(0);
    expect(filled(svg, TIER_PALETTE.dark[0] ?? "")).toBe(freeVip);
    expect(plain(svg)).toContain(">Normale 12,90 €</text>");
    expect(plain(svg)).toContain(">Vip 13,90 €</text>");
    expect(filled(draw("light"), TIER_PALETTE.light[0] ?? "")).toBe(freeVip);
  });

  it("stays as before when there is one price or none", () => {
    const without = draw("dark", []);

    expect(draw("dark", tiers.slice(0, 1))).toBe(without);
    expect(filled(without, TIER_PALETTE.dark[0] ?? "")).toBe(0);
    expect(filled(without, HALL_PALETTE.dark.free)).toBeGreaterThan(0);
  });

  it("gives the free seats of the legend every colour they have on the map, not that of one price", () => {
    const [free] = hallLegend(hall, occupancy, analyzeSeats(hall, occupancy, rule), rule, { title: "", subtitle: "", labels: copy.hall.labels, formatTier, theme: "dark", tiers });

    expect(free?.text).toMatch(/^Liberi \d+$/);
    expect(free?.swatch).toContain(`fill="${HALL_PALETTE.dark.free}"`);
    expect(free?.swatch).toContain(`fill="${TIER_PALETTE.dark[0]}"`);
  });

  it("leaves every text of the legend the room it takes", () => {
    const long = tiers.map((tier) => ({ ...tier, name: "Classic premium" }));
    const svg = draw("dark", long);
    const texts = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="14"[^>]*>([^<]*)</g)].map(([, x, y, text = ""]) => ({ x: Number(x), y: Number(y), end: Number(x) + text.length * 6.7 }));
    const width = Number(/width="(\d+)"/.exec(svg)?.[1]);

    expect(texts.length).toBe(7 + tiers.length);
    for (const one of texts) {
      const next = texts.find((other) => other.y === one.y && other.x > one.x);
      expect(one.end).toBeLessThan(next?.x ?? width);
    }
  });

  it("drops title and subtitle in the compact version", () => {
    const compact = draw("dark", tiers, true);

    expect(compact).not.toContain(">Avengers</text>");
    expect(compact).not.toContain("SALA 07 XL");
    expect(compact).not.toContain("Vip");
  });
});

describe("trend across days", () => {
  const start = Date.parse("2026-12-15T19:30:00Z");
  const points = [
    { t: start, free: 44, freeGood: 0 },
    { t: start + 20 * 3_600_000, free: 40, freeGood: 2 },
    { t: start + 44 * 3_600_000, free: 30, freeGood: 5 },
  ];

  it("writes day and time, not the time alone", () => {
    expect(formatDayTime(start)).toBe("mar 15/12 20:30");
  });

  it("finds the midnights in Rome between two moments, in winter and in summer", () => {
    expect(romeMidnightsBetween(start, start + 44 * 3_600_000).map((t) => new Date(t).toISOString())).toEqual(["2026-12-15T23:00:00.000Z", "2026-12-16T23:00:00.000Z"]);
    expect(new Date(romeMidnight("2026-07-01")).toISOString()).toBe("2026-06-30T22:00:00.000Z");
  });

  it("draws a line for each new day, names the day and gives every point its full label", () => {
    const marks = romeMidnightsBetween(points[0]?.t ?? 0, points[2]?.t ?? 0).map((t) => ({ t, label: `D${new Date(t).getUTCDate()}` }));
    const svg = renderTrendSvg(points, { width: 640, height: 240, labels: { free: "Liberi", freeGood: "Zona", time: formatDayTime }, dayMarks: marks });

    expect([...svg.matchAll(/<line [^>]*data-day="/g)]).toHaveLength(2);
    expect(svg).toContain(">D16</text>");
    expect(svg).not.toContain(">D15</text>");
    expect(svg).toContain(">mar 15/12 20:30</text>");
    expect(svg).toContain('data-label="mer 16/12 16:30"');
  });

  it("draws no day line when everything happened on one day", () => {
    const svg = renderTrendSvg(points.slice(0, 1), { width: 640, height: 240, labels: { free: "Liberi", freeGood: "Zona", time: formatDayTime }, dayMarks: [] });

    expect(svg).not.toContain("data-day");
  });
});
