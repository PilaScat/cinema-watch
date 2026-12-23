import { publishedMinutes } from "../../show-length.js";
import type { Showing } from "../../types.js";
import { copy, formatDuration } from "../i18n.js";

function filmMinutes(showing: Showing): number[] {
  return showing.durationMinutes !== null && showing.durationMinutes > 0 ? [showing.durationMinutes] : [];
}

function totalMinutes(showing: Showing): number[] {
  const total = publishedMinutes(showing);
  return total !== null && total > (showing.durationMinutes ?? 0) ? [total] : [];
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
