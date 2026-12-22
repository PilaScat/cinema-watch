import type { Showing } from "../../types.js";
import { copy, formatDuration } from "../i18n.js";

const MINUTE_MS = 60_000;

function filmMinutes(showing: Showing): number[] {
  return showing.durationMinutes !== null && showing.durationMinutes > 0 ? [showing.durationMinutes] : [];
}

function totalMinutes(showing: Showing): number[] {
  if (showing.endsAt === undefined) return [];
  const total = Math.round((Date.parse(`${showing.endsAt}Z`) - Date.parse(`${showing.startsAt}Z`)) / MINUTE_MS);
  return total > (showing.durationMinutes ?? 0) ? [total] : [];
}

function rangeOf(minutes: number[]): string | null {
  if (minutes.length === 0) return null;
  return [...new Set([Math.min(...minutes), Math.max(...minutes)])].map(formatDuration).join(" - ");
}

export function durationText(showings: Showing[]): string | null {
  const film = rangeOf(showings.flatMap(filmMinutes));
  const total = rangeOf(showings.flatMap(totalMinutes));
  const parts = [film, total === null ? null : copy.ui.theatres.withAds(total)].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

export function withDuration(text: string, showings: Showing[]): string {
  return [text, durationText(showings)].filter((part) => part !== null).join(" · ");
}
