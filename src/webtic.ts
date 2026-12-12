import { z } from "zod";
import { ApiShapeError } from "./errors.js";
import { hallKey } from "./keys.js";
import type { Hall, Occupancy, PerformanceInfo, PriceTier, Seat } from "./types.js";

export const HALL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface HallStore {
  get(key: string): Promise<Hall | null>;
  set(hall: Hall): Promise<void>;
}

export interface WebticClientOptions {
  hallStore: HallStore;
  now?: () => number;
}

export interface HallResult {
  hall: Hall;
  refreshed: boolean;
  changed: boolean;
}

const priceSchema = z.object({
  TotalPrice: z.number().nullish(),
  PriceType: z.number().nullish().catch(null),
  PriceDescription: z.string().nullish().catch(null),
  SectorName: z.string().nullish().catch(null),
});

export const sectorPriceSchema = z.object({
  SectorId: z.string().nullish().catch(null),
  SectorName: z.string().nullish().catch(null),
  Prices: z.array(priceSchema).nullish(),
});

export type SectorPrices = z.infer<typeof sectorPriceSchema>;

const FULL_PRICE_TYPE = 1;

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

function inCents(price: number): number {
  return Math.round(price * 100) / 100;
}

function tierPrice(sector: SectorPrices): number | null {
  const prices = (sector.Prices ?? []).filter((price) => (price.TotalPrice ?? 0) > 0);
  const full = prices.filter((price) => price.PriceType === FULL_PRICE_TYPE).flatMap((price) => price.TotalPrice ?? []);
  const all = prices.flatMap((price) => price.TotalPrice ?? []);
  const chosen = full.length > 0 ? full : all;
  return chosen.length > 0 ? inCents(Math.max(...chosen)) : null;
}

function sectorLabel(sector: SectorPrices): string {
  const own = (sector.SectorName ?? "").trim();
  const fromPrices = (sector.Prices ?? []).map((price) => (price.SectorName ?? "").trim());
  return [own === (sector.SectorId ?? "").trim() ? "" : own, ...fromPrices].find((name) => name !== "") ?? "";
}

function tierName(sector: SectorPrices): string {
  const name = sectorLabel(sector);
  if (name !== "") return capitalized(name);
  return (sector.Prices ?? []).some((price) => /\bVIP\b/i.test(price.PriceDescription ?? "")) ? "VIP" : "";
}

export function priceTiers(sectors: SectorPrices[]): PriceTier[] {
  const tiers = new Map<string, PriceTier>();
  for (const sector of sectors) {
    const price = tierPrice(sector);
    const id = sector.SectorId ?? "";
    if (id === "" || price === null) continue;
    const known = tiers.get(id);
    if (!known || price < known.price) tiers.set(id, { sector: id, name: tierName(sector), price });
  }
  return [...tiers.values()].sort((a, b) => a.price - b.price);
}

export function parseSeatId(id: string): { rowLabel: string; number: number | null } {
  const slash = id.lastIndexOf("/");
  if (slash < 0) return { rowLabel: id, number: null };
  const rawNumber = id.slice(slash + 1);
  return {
    rowLabel: id.slice(0, slash),
    number: /^\d+$/.test(rawNumber) ? Number(rawNumber) : null,
  };
}

const MAX_GRID = 1000;

export function drawableSeats(seats: Seat[]): Seat[] {
  if (seats.length === 0) throw new ApiShapeError("webtic", "screen: no seats");
  for (const seat of seats) {
    if (!Number.isInteger(seat.row) || seat.row < 0 || seat.row > MAX_GRID) throw new ApiShapeError("webtic", `screen: Row ${seat.row} of ${seat.id}`);
    if (!Number.isInteger(seat.column) || seat.column < 0 || seat.column > MAX_GRID) throw new ApiShapeError("webtic", `screen: Column ${seat.column} of ${seat.id}`);
  }
  return seats;
}

export function createMemoryHallStore(): HallStore {
  const halls = new Map<string, Hall>();
  return {
    get: (key) => Promise.resolve(halls.get(key) ?? null),
    set: (hall) => {
      halls.set(hall.key, hall);
      return Promise.resolve();
    },
  };
}

function assertPositiveIntegers(ids: Record<string, number>): void {
  for (const [name, value] of Object.entries(ids)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new ApiShapeError("webtic", `invalid ${name}: ${String(value)}`);
    }
  }
}

function seatIdSet(hall: Hall): Set<string> {
  return new Set(hall.seats.map((seat) => seat.id));
}

function sameMembers(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

function hasUnknownSeats(hall: Hall, occupancy: Occupancy): boolean {
  const known = seatIdSet(hall);
  return Object.keys(occupancy.taken).some((id) => !known.has(id));
}

export interface SeatTransport {
  performance(localId: number, performanceId: number): Promise<PerformanceInfo>;
  occupancy(localId: number, performanceId: number): Promise<Occupancy>;
  screen(localId: number, screenId: number, fetchedAt: number): Promise<Hall>;
}

export function createSeatClient(transport: SeatTransport, options: WebticClientOptions) {
  const now = options.now ?? (() => Date.now());

  const performance = (localId: number, performanceId: number): Promise<PerformanceInfo> => transport.performance(localId, performanceId);

  const occupancy = (localId: number, performanceId: number): Promise<Occupancy> => transport.occupancy(localId, performanceId);

  async function downloadHall(localId: number, screenId: number, cached: Hall | null): Promise<HallResult> {
    const hall = await transport.screen(localId, screenId, now());
    await options.hallStore.set(hall);
    const changed = cached !== null && !sameMembers(seatIdSet(cached), seatIdSet(hall));
    return { hall, refreshed: true, changed };
  }

  async function hall(localId: number, screenId: number, current?: Occupancy): Promise<HallResult> {
    assertPositiveIntegers({ LocalId: localId, ScreenId: screenId });
    const cached = await options.hallStore.get(hallKey(localId, screenId));
    const usable =
      cached !== null &&
      now() - cached.fetchedAt < HALL_TTL_MS &&
      (current === undefined || !hasUnknownSeats(cached, current));
    if (usable) return { hall: cached, refreshed: false, changed: false };
    return downloadHall(localId, screenId, cached);
  }

  return { performance, occupancy, hall };
}
