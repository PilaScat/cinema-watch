import type { Context } from "hono";
import { calendarFile, googleCalendarUrl, type CalendarEvent } from "../../calendar.js";
import { romeInstant } from "../../dates.js";
import { showMinutes } from "../../show-length.js";
import { showtimeOf, type Ticket } from "../../tickets/model.js";
import type { PerformanceInfo, Showing, Theatre } from "../../types.js";
import { LinkButton, MoreMenu } from "../components.js";
import { copy, localized } from "../i18n.js";

const ui = localized((all) => all.ui.calendar);
const MINUTE_MS = 60_000;

function joined(parts: Array<string | null | undefined>, separator: string): string {
  return parts.filter((part) => part !== null && part !== undefined && part !== "").join(separator);
}

function minutesOf(showing: Showing | undefined): number {
  const published = showing?.endsAt === undefined ? 0 : (Date.parse(`${showing.endsAt}Z`) - Date.parse(`${showing.startsAt}Z`)) / MINUTE_MS;
  return published > 0 ? published : showMinutes(showing?.durationMinutes ?? null);
}

export function showingEvent(input: { title: string; performance: PerformanceInfo; showing: Showing | undefined; theatre: Theatre | undefined; url: string | null }): CalendarEvent {
  const { performance, showing, theatre } = input;
  const start = romeInstant(performance.startTime.slice(0, 10), performance.startTime.slice(11, 16));
  return {
    uid: `showing-${performance.key}`,
    title: input.title,
    start,
    end: start + minutesOf(showing) * MINUTE_MS,
    location: joined([theatre?.name, theatre?.city], ", "),
    details: [joined([performance.screenName, showing?.formatGroup, showing?.language], " · "), input.url ?? ""].filter((line) => line !== ""),
  };
}

export function ticketEvent(ticket: Ticket): CalendarEvent {
  const { row, seat } = copy.ui.tickets.card;
  const start = showtimeOf(ticket);
  const place = [ticket.room, ticket.row === "" ? "" : `${row} ${ticket.row}`, ticket.seat === "" ? "" : `${seat} ${ticket.seat}`];
  return {
    uid: `ticket-${ticket.id}`,
    title: ticket.title,
    start,
    end: start + showMinutes(ticket.durationMinutes) * MINUTE_MS,
    location: joined([ticket.theatre, ticket.address], ", "),
    details: [joined(place, " · ")].filter((line) => line !== ""),
  };
}

export function CalendarMenu(props: { event: CalendarEvent; file: string }) {
  return (
    <MoreMenu label={ui.add} shortLabel={ui.short} icon="calendarPlus" align="start">
      <LinkButton href={googleCalendarUrl(props.event)} label={ui.google} icon="externalLink" variant="ghost" external />
      <LinkButton href={props.file} label={ui.file} icon="download" variant="ghost" />
    </MoreMenu>
  );
}

export function calendarResponse(c: Context, event: CalendarEvent, now: number): Response {
  return c.body(calendarFile(event, now), 200, {
    "content-type": "text/calendar; charset=utf-8",
    "content-disposition": `inline; filename="${event.uid}.ics"`,
    "cache-control": "private, no-store",
  });
}
