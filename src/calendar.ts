import { romeNow } from "./dates.js";

export interface CalendarEvent {
  uid: string;
  title: string;
  start: number;
  end: number;
  location: string;
  details: string[];
}

const GOOGLE_URL = "https://calendar.google.com/calendar/render";
const TIME_ZONE = "Europe/Rome";
const LINE_BYTES = 75;

function romeStamp(at: number): string {
  const { day, time } = romeNow(new Date(at));
  return `${day.replaceAll("-", "")}T${time.replace(":", "")}00`;
}

function utcStamp(at: number): string {
  return new Date(at).toISOString().replace(/\.\d{3}/, "").replaceAll(/[-:]/g, "");
}

export function googleCalendarUrl(event: CalendarEvent): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${romeStamp(event.start)}/${romeStamp(event.end)}`,
    ctz: TIME_ZONE,
    details: event.details.join("\n"),
    location: event.location,
  });
  return `${GOOGLE_URL}?${params.toString()}`;
}

function escaped(text: string): string {
  return text.replaceAll(/[\\;,]/g, "\\$&").replaceAll(/\r?\n/g, "\\n");
}

function folded(line: string): string {
  const lines = [""];
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > LINE_BYTES) {
      lines.push(" ");
      bytes = 1;
    }
    lines[lines.length - 1] += char;
    bytes += size;
  }
  return lines.join("\r\n");
}

export function calendarFile(event: CalendarEvent, now: number): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//cinema-watch//cinema-watch//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}@cinema-watch`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(event.start)}`,
    `DTEND:${utcStamp(event.end)}`,
    `SUMMARY:${escaped(event.title)}`,
    `LOCATION:${escaped(event.location)}`,
    `DESCRIPTION:${escaped(event.details.join("\n"))}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(folded)
    .join("\r\n");
}
