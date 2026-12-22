import { copy } from "./copy.js";
import { escapeHtml, formatDay, formatEur, formatGroup, formatTime } from "./format.js";
import type { Hunt, HuntEvent, RoundMessage, SeatSummary, ShowingSnapshot } from "./model.js";
import type { SeatGroup } from "./types.js";

export const TEXT_LIMIT = 4096;

export interface ComposeContext {
  hunt: Hunt;
  publicUrl: string | null;
  albumSize: number;
  theatreNames: Record<string, string>;
}

export interface DigestEntry {
  hunt: Hunt;
  showings: ShowingSnapshot[];
  mutedUntil: number | null;
}

interface PhotoCandidate {
  showing: ShowingSnapshot;
  seats: SeatSummary;
  freed: boolean;
}

function candidateOf(showing: ShowingSnapshot, freed: boolean): PhotoCandidate | null {
  return showing.seats ? { showing, seats: showing.seats, freed } : null;
}

function photoCandidate(event: HuntEvent): PhotoCandidate | null {
  switch (event.kind) {
    case "newShowing":
      return candidateOf(event.showing, false);
    case "seatsFreed":
      return candidateOf(event.showing, true);
    case "lastSeats":
      return event.freeInZone > 0 ? candidateOf(event.showing, false) : null;
    case "moved":
      return candidateOf(event.to, false);
    default:
      return null;
  }
}

function comparePhotoCandidates(a: PhotoCandidate, b: PhotoCandidate): number {
  if (a.freed !== b.freed) return a.freed ? -1 : 1;
  const zoneDiff = b.seats.freeInZone - a.seats.freeInZone;
  if (zoneDiff !== 0) return zoneDiff;
  const scoreDiff = (b.seats.best[0]?.score ?? -1) - (a.seats.best[0]?.score ?? -1);
  if (scoreDiff !== 0) return scoreDiff;
  return a.showing.startsAt.localeCompare(b.showing.startsAt);
}

function rankedPhotoShowings(events: HuntEvent[], albumSize: number): ShowingSnapshot[] {
  const ranked = events
    .map(photoCandidate)
    .filter((candidate): candidate is PhotoCandidate => candidate !== null)
    .sort(comparePhotoCandidates);
  const unique = new Map<string, ShowingSnapshot>();
  for (const candidate of ranked) {
    if (!unique.has(candidate.showing.key)) unique.set(candidate.showing.key, candidate.showing);
  }
  return [...unique.values()].slice(0, albumSize);
}

const MAX_LINKED_SHOWINGS = 3;

interface Section {
  title: string;
  items: string[][];
}

type EventOf<K extends HuntEvent["kind"]> = Extract<HuntEvent, { kind: K }>;

function theatreName(slug: string, context: ComposeContext): string {
  return escapeHtml(context.theatreNames[slug] ?? slug);
}

function dayTime(showing: ShowingSnapshot): string {
  return `${formatDay(showing.day)} ${showing.time}`;
}

function seatsPart(showing: ShowingSnapshot): string {
  if (!showing.seats) return copy.messages.noPlan;
  return copy.messages.seats(showing.seats.free, showing.seats.freeInZone);
}

function showingLine(showing: ShowingSnapshot, context: ComposeContext, tail: string | null): string {
  const parts = [
    copy.messages.showingLine(
      formatDay(showing.day),
      showing.time,
      theatreName(showing.theatreSlug, context),
      escapeHtml(showing.room),
      escapeHtml(showing.format),
    ),
  ];
  if (tail !== null) parts.push(tail);
  if (showing.priceFrom !== null) parts.push(copy.messages.price(formatEur(showing.priceFrom)));
  return parts.join(copy.messages.separator);
}

function ofKind<K extends HuntEvent["kind"]>(
  events: HuntEvent[],
  kind: K,
  start: (event: EventOf<K>) => ShowingSnapshot,
): Array<EventOf<K>> {
  return events
    .filter((event): event is EventOf<K> => event.kind === kind)
    .sort((a, b) => start(a).startsAt.localeCompare(start(b).startsAt));
}

function bestLine(groups: SeatGroup[]): string[] {
  if (groups.length === 0) return [];
  return [copy.messages.best(groups.map((group) => escapeHtml(formatGroup(group))).join(", "))];
}

function buildSections(events: HuntEvent[], context: ComposeContext): Section[] {
  const { sections } = copy.messages;
  const freed = ofKind(events, "seatsFreed", (event) => event.showing).map((event) => [
    showingLine(event.showing, context, seatsPart(event.showing)),
    ...bestLine(event.groups),
  ]);
  const created = ofKind(events, "newShowing", (event) => event.showing).map((event) => [
    showingLine(event.showing, context, seatsPart(event.showing)),
    ...bestLine(event.showing.seats?.best ?? []),
  ]);
  const lastSeats = ofKind(events, "lastSeats", (event) => event.showing).map((event) => [
    showingLine(event.showing, context, copy.messages.lastSeats(event.freeInZone)),
    ...bestLine(event.showing.seats?.best ?? []),
  ]);
  const moved = ofKind(events, "moved", (event) => event.to).map((event) => [
    copy.messages.moved(
      dayTime(event.from),
      dayTime(event.to),
      theatreName(event.to.theatreSlug, context),
      escapeHtml(event.to.room),
    ),
  ]);
  const cancelled = ofKind(events, "cancelled", (event) => event.showing).map((event) => [
    showingLine(event.showing, context, null),
  ]);
  const movies = events
    .filter((event): event is EventOf<"movieAppeared"> => event.kind === "movieAppeared")
    .map((event) => [copy.messages.movieAppeared(escapeHtml(event.movie.title), theatreName(event.theatreSlug, context))]);
  return [
    { title: sections.freed, items: freed },
    { title: sections.created, items: created },
    { title: sections.lastSeats, items: lastSeats },
    { title: sections.moved, items: moved },
    { title: sections.cancelled, items: cancelled },
    { title: sections.movies, items: movies },
  ].filter((section) => section.items.length > 0);
}

function telegramLength(text: string): number {
  return text.length + text.split("\n").length - 1;
}

function renderText(sections: Section[], kept: number, header: string, footer: string[], omitted: number): string {
  const lines = [header];
  let remaining = kept;
  for (const section of sections) {
    if (remaining === 0) break;
    const items = section.items.slice(0, remaining);
    remaining -= items.length;
    lines.push("", copy.messages.sectionTitle(section.title), ...items.flat());
  }
  if (omitted > 0) lines.push(copy.messages.more(omitted));
  if (footer.length > 0) lines.push("", ...footer);
  return lines.join("\n");
}

function fitText(sections: Section[], header: string, footer: string[]): string {
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  let kept = total;
  let text = renderText(sections, kept, header, footer, 0);
  while (telegramLength(text) > TEXT_LIMIT && kept > 0) {
    kept--;
    text = renderText(sections, kept, header, footer, total - kept);
  }
  return text;
}

function linkLines(photos: ShowingSnapshot[], context: ComposeContext): string[] {
  const { links } = copy.messages;
  const line = (label: string, url: string): string => copy.messages.link(label, escapeHtml(url));
  const linked = photos.slice(0, MAX_LINKED_SHOWINGS);
  const oneDay = new Set(linked.map((showing) => showing.day)).size === 1;
  const whenOf = (showing: ShowingSnapshot): string | null => (linked.length === 1 ? null : oneDay ? showing.time : dayTime(showing));
  const buy = linked.map((showing) => line(links.buy(whenOf(showing)), showing.cartUrl));
  if (context.publicUrl === null) return buy;
  const base = context.publicUrl.replace(/\/+$/, "");
  const huntId = encodeURIComponent(context.hunt.id);
  const halls = linked.map((showing) => line(links.openHall(whenOf(showing)), `${base}/showings/${showing.key}?hunt=${huntId}`));
  return [...buy, ...halls, line(links.openHunt, `${base}/hunts/${huntId}`)];
}

export function composeRound(events: HuntEvent[], context: ComposeContext): RoundMessage | null {
  if (events.length === 0) return null;
  const photos = rankedPhotoShowings(events, context.albumSize);
  const header = copy.messages.huntHeader(escapeHtml(context.hunt.name));
  return { text: fitText(buildSections(events, context), header, linkLines(photos, context)), photoKeys: photos.map((showing) => showing.key) };
}

function withMutedSuffix(line: string, entry: DigestEntry): string {
  if (entry.mutedUntil === null) return line;
  return `${line}${copy.messages.separator}${copy.messages.digest.mutedUntil(formatTime(entry.mutedUntil))}`;
}

function bestShowing(showings: ShowingSnapshot[]): ShowingSnapshot | null {
  const score = (showing: ShowingSnapshot): number => showing.seats?.best[0]?.score ?? -1;
  const candidates = showings
    .filter((showing) => showing.seats?.ok === true && showing.seats.best.length > 0)
    .sort((a, b) => score(b) - score(a) || a.startsAt.localeCompare(b.startsAt));
  return candidates[0] ?? null;
}

function bestLines(entry: DigestEntry): string[] {
  const showing = bestShowing(entry.showings);
  const group = showing?.seats?.best[0];
  if (!showing || !group) return [];
  const parts = [dayTime(showing), escapeHtml(showing.room), copy.messages.best(escapeHtml(formatGroup(group)))];
  if (showing.priceFrom !== null) parts.push(copy.messages.price(formatEur(showing.priceFrom)));
  return [parts.join(copy.messages.separator)];
}

function digestLine(entry: DigestEntry): string {
  const withSeats = entry.showings.filter((showing) => showing.seats?.ok === true).length;
  return withMutedSuffix(
    copy.messages.digest.huntLine(escapeHtml(entry.hunt.name), entry.showings.length, withSeats),
    entry,
  );
}

function chunkLines(header: string, lines: string[]): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  const render = (body: string[]): string => `${header}\n\n${body.join("\n")}`;
  for (const line of lines) {
    if (current.length > 0 && telegramLength(render([...current, line])) > TEXT_LIMIT) {
      chunks.push(render(current));
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) chunks.push(render(current));
  return chunks;
}

export function composeDigest(entries: DigestEntry[]): string[] {
  return chunkLines(copy.messages.digest.header, entries.flatMap((entry) => [digestLine(entry), ...bestLines(entry)]));
}
