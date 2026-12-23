import { describe, expect, it } from "vitest";
import { calendarFile, googleCalendarUrl, type CalendarEvent } from "../src/calendar.js";
import { romeInstant } from "../src/dates.js";
import { publishedMinutes, showMinutes } from "../src/show-length.js";
import { showtimeOf } from "../src/tickets/model.js";
import { showingEvent } from "../src/web/parts/calendar.js";
import type { PerformanceInfo, Showing, Theatre } from "../src/types.js";

const NOW = Date.UTC(2026, 11, 23, 9, 0, 0, 500);
const MINUTE = 60_000;

const event = (overrides: Partial<CalendarEvent> = {}): CalendarEvent => ({
  uid: "showing-5116-575978",
  title: "Dune - Parte Tre",
  start: romeInstant("2026-12-26", "21:10"),
  end: romeInstant("2026-12-26", "21:10") + 201 * MINUTE,
  location: "UCI Cinemas Verona, San Giovanni Lupatoto",
  details: ["Sala 1 · IMAX"],
  ...overrides,
});

const performance: PerformanceInfo = { key: "5116-575978", hallKey: "5116-1", eventRef: "1", screenName: "Sala 1", startTime: "2026-12-26T21:10:00", title: "DUNE", priceFrom: null };
const showing = (overrides: Partial<Showing> = {}): Showing => ({
  key: "5116-575978",
  theatreSlug: "uci-cinemas-verona",
  movie: { slug: "dune-parte-tre", title: "Dune - Parte Tre", poster: null },
  format: "IMAX",
  formatGroup: "IMAX",
  language: "Italiano",
  day: "2026-12-26",
  startsAt: "2026-12-26T21:10:00",
  time: "21:10",
  room: "Sala 1",
  durationMinutes: 166,
  cartUrl: "https://example.invalid",
  ...overrides,
});
const theatre = { slug: "uci-cinemas-verona", name: "UCI Cinemas Verona", city: "San Giovanni Lupatoto" } as Theatre;
const minutesOf = (item: Showing | undefined) => {
  const built = showingEvent({ title: "Dune", performance, showing: item, theatre, url: null });
  return (built.end - built.start) / MINUTE;
};

function fieldsOf(file: string): Map<string, string> {
  return new Map(
    file
      .replaceAll("\r\n ", "")
      .split("\r\n")
      .filter((line) => line !== "")
      .map((line): [string, string] => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)]),
  );
}

describe("Google Calendar link", () => {
  it("carries the event in Rome time, past midnight too", () => {
    const url = new URL(googleCalendarUrl(event()));

    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: "TEMPLATE",
      text: "Dune - Parte Tre",
      dates: "20261226T211000/20261227T003100",
      ctz: "Europe/Rome",
      details: "Sala 1 · IMAX",
      location: "UCI Cinemas Verona, San Giovanni Lupatoto",
    });
  });

  it("keeps commas, accents and ampersands of a title", () => {
    const title = "Tom & Jerry, l'età dell'oro + 1";

    expect(new URL(googleCalendarUrl(event({ title }))).searchParams.get("text")).toBe(title);
  });
});

describe("calendar file", () => {
  it("writes one event in UTC with a fixed identifier", () => {
    const file = calendarFile(event(), NOW);
    const fields = fieldsOf(file);

    expect(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(file.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
    expect(fields.get("UID")).toBe("showing-5116-575978@cinema-watch");
    expect(fields.get("DTSTAMP")).toBe("20261223T090000Z");
    expect(fields.get("DTSTART")).toBe("20261226T201000Z");
    expect(fields.get("DTEND")).toBe("20261226T233100Z");
    expect(fieldsOf(calendarFile(event(), NOW + MINUTE)).get("UID")).toBe(fields.get("UID"));
  });

  it("escapes commas, semicolons, backslashes and line breaks", () => {
    const fields = fieldsOf(calendarFile(event({ title: "Io, tu; e \\ noi", details: ["Sala 1", "https://example.invalid/a?b=1,2"] }), NOW));

    expect(fields.get("SUMMARY")).toBe("Io\\, tu\\; e \\\\ noi");
    expect(fields.get("DESCRIPTION")).toBe("Sala 1\\nhttps://example.invalid/a?b=1\\,2");
  });

  it("folds long lines at 75 bytes without splitting an accented letter", () => {
    const title = "è".repeat(120);
    const file = calendarFile(event({ title }), NOW);

    expect(Math.max(...file.split("\r\n").map((line) => Buffer.byteLength(line)))).toBeLessThanOrEqual(75);
    expect(fieldsOf(file).get("SUMMARY")).toBe(title);
  });
});

describe("times on the days the clocks change", () => {
  it.each([
    ["2026-10-25", "21:00", "2026-10-25T20:00:00.000Z"],
    ["2027-03-28", "21:00", "2027-03-28T19:00:00.000Z"],
    ["2026-10-24", "23:30", "2026-10-24T21:30:00.000Z"],
    ["2026-07-01", "00:10", "2026-06-30T22:10:00.000Z"],
    ["2027-03-28", "02:30", "2027-03-28T01:30:00.000Z"],
  ])("%s %s in Rome", (day, time, expected) => {
    expect(new Date(romeInstant(day, time)).toISOString()).toBe(expected);
    expect(showtimeOf({ day, time })).toBe(romeInstant(day, time));
  });
});

describe("end of a showing", () => {
  it("is the published one, or the length plus the ads, or three hours", () => {
    expect(minutesOf(showing({ endsAt: "2026-12-27T00:20:00" }))).toBe(190);
    expect(minutesOf(showing())).toBe(201);
    expect(minutesOf(showing({ durationMinutes: null }))).toBe(180);
    expect(minutesOf(showing({ durationMinutes: 0 }))).toBe(180);
    expect(minutesOf(undefined)).toBe(180);
    expect(minutesOf(showing({ endsAt: "2026-12-26T21:10:00" }))).toBe(201);
    expect([null, 0, 100].map(showMinutes)).toEqual([180, 180, 135]);
  });

  it.each([
    ["autumn, end on the new clock", "2026-10-24T23:30:00", "2026-10-25T02:10:00", 220],
    ["autumn, end added up", "2026-10-24T23:30:00", "2026-10-25T03:10:00", 220],
    ["autumn, over before the change", "2026-10-24T21:30:00", "2026-10-25T01:10:00", 220],
    ["autumn, begun after midnight", "2026-10-25T00:10:00", "2026-10-25T02:50:00", 220],
    ["spring, end on the new clock", "2027-03-27T23:30:00", "2027-03-28T04:10:00", 220],
    ["spring, end added up", "2027-03-27T23:30:00", "2027-03-28T03:10:00", 220],
    ["the evening after the change", "2026-10-25T20:30:00", "2026-10-26T00:10:00", 220],
  ])("counts the real minutes on the night the clocks change: %s", (_, startsAt, endsAt, minutes) => {
    expect(publishedMinutes({ startsAt, endsAt, durationMinutes: 185 })).toBe(minutes);
  });

  it("leaves out what is not known", () => {
    const bare = showingEvent({ title: "Dune", performance, showing: undefined, theatre: undefined, url: null });
    const full = showingEvent({ title: "Dune", performance, showing: showing(), theatre, url: "https://cinema.example/showings/5116-575978" });

    expect(bare).toMatchObject({ location: "", details: ["Sala 1"] });
    expect(full).toMatchObject({ location: "UCI Cinemas Verona, San Giovanni Lupatoto", details: ["Sala 1 · IMAX · Italiano", "https://cinema.example/showings/5116-575978"] });
  });
});
