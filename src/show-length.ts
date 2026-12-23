import { addDays, romeMidnight } from "./dates.js";
import type { Showing } from "./types.js";

const ADS_MINUTES = 35;
const UNKNOWN_LENGTH_MINUTES = 3 * 60;
const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const CLOCKS_CHANGE_FROM = "02:00";
const CLOCKS_CHANGE_TO = "03:00";

export function showMinutes(durationMinutes: number | null): number {
  return durationMinutes === null || durationMinutes <= 0 ? UNKNOWN_LENGTH_MINUTES : durationMinutes + ADS_MINUTES;
}

function clockChangeMinutes(startsAt: string, endsAt: string): number {
  const day = endsAt.slice(0, 10);
  if (startsAt >= `${day}T${CLOCKS_CHANGE_TO}` || endsAt < `${day}T${CLOCKS_CHANGE_FROM}`) return 0;
  return (romeMidnight(addDays(day, 1)) - romeMidnight(day)) / MINUTE_MS - DAY_MINUTES;
}

export function publishedMinutes(showing: Pick<Showing, "startsAt" | "endsAt" | "durationMinutes">): number | null {
  const { startsAt, endsAt } = showing;
  if (endsAt === undefined) return null;
  const onTheClock = Math.round((Date.parse(`${endsAt}Z`) - Date.parse(`${startsAt}Z`)) / MINUTE_MS);
  if (onTheClock <= 0) return null;
  const elapsed = onTheClock + clockChangeMinutes(startsAt, endsAt);
  const expected = showMinutes(showing.durationMinutes);
  return Math.abs(elapsed - expected) < Math.abs(onTheClock - expected) ? elapsed : onTheClock;
}
