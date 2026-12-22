import { titleKey } from "../movie-groups.js";
import { normalizeTitle } from "../uci.js";
import type { IsoDay, Showing, Theatre } from "../types.js";
import { finished, type Ticket } from "./model.js";

const RETRY_MS = 6 * 60 * 60_000;

export interface DurationLookupDeps {
  theatres(): Promise<Theatre[]>;
  programming(theatreSlug: string): Promise<Map<IsoDay, Showing[]>>;
  now(): number;
}

export function durationIn(ticket: Ticket, showings: Showing[]): number | null {
  const film = titleKey(ticket.title).text;
  const known = showings.filter((showing) => (showing.durationMinutes ?? 0) > 0 && titleKey(showing.movie.title).text === film);
  const own = known.find((showing) => showing.startsAt.startsWith(`${ticket.day}T${ticket.time}`));
  return (own ?? known[0])?.durationMinutes ?? null;
}

export function createDurationLookup(deps: DurationLookupDeps) {
  const triedAt = new Map<string, number>();

  function due(ticket: Ticket): boolean {
    const tried = triedAt.get(ticket.id);
    return ticket.durationMinutes === null && ticket.theatre !== "" && !finished(ticket, deps.now()) && (tried === undefined || deps.now() - tried >= RETRY_MS);
  }

  return async function lookup(tickets: Ticket[]): Promise<Map<string, number>> {
    const found = new Map<string, number>();
    const waiting = tickets.filter(due);
    if (waiting.length === 0) return found;
    for (const ticket of waiting) triedAt.set(ticket.id, deps.now());
    const slugs = new Map((await deps.theatres()).map((theatre) => [normalizeTitle(theatre.name), theatre.slug]));
    for (const ticket of waiting) {
      const slug = slugs.get(normalizeTitle(ticket.theatre));
      if (slug === undefined) continue;
      const minutes = durationIn(ticket, [...(await deps.programming(slug)).values()].flat());
      if (minutes !== null) found.set(ticket.id, minutes);
    }
    return found;
  };
}
