import { describe, expect, it } from "vitest";
import type { Showing } from "../src/types.js";
import { withLocale } from "../src/web/i18n.js";
import { durationText, withDuration } from "../src/web/parts/duration.js";

const STARTS_AT = "2026-12-16T23:10:00";

function showing(durationMinutes: number | null, endsAt?: string): Showing {
  return {
    key: "space-1028-1",
    theatreSlug: "space-1028",
    movie: { slug: "dune", title: "Dune", poster: null },
    format: "2D",
    formatGroup: "2D",
    language: "ITA",
    day: "2026-12-16",
    startsAt: STARTS_AT,
    time: "23:10",
    room: "Sala 7",
    durationMinutes,
    ...(endsAt === undefined ? {} : { endsAt }),
    cartUrl: "https://example.com",
  };
}

const italian = (showings: Showing[]): string | null => withLocale("it", () => durationText(showings));

describe("duration of a film", () => {
  it("gives the film alone when the circuit has no end time", () => {
    expect(italian([showing(134), showing(134)])).toBe("2h 14min");
    expect(italian([showing(52)])).toBe("52min");
    expect(italian([showing(120)])).toBe("2h");
  });

  it("adds the total with the ads from the end time, also past midnight", () => {
    expect(italian([showing(134, "2026-12-17T01:59:00")])).toBe("2h 14min, 2h 49min con la pubblicità");
    expect(withLocale("en", () => durationText([showing(134, "2026-12-17T01:59:00")]))).toBe("2h 14m, 2h 49m with ads");
  });

  it("leaves out an end time that is not after the film", () => {
    expect(italian([showing(134, "2026-12-17T01:24:00")])).toBe("2h 14min");
    expect(italian([showing(null, STARTS_AT)])).toBeNull();
  });

  it("gives the total alone when the length of the film is missing", () => {
    expect(italian([showing(null, "2026-12-17T01:59:00")])).toBe("2h 49min con la pubblicità");
  });

  it("gives the shortest and the longest when the showings differ", () => {
    expect(italian([showing(140), showing(134), showing(137), showing(null)])).toBe("2h 14min - 2h 20min");
  });

  it("is silent without a length, or with a length of zero", () => {
    expect(italian([])).toBeNull();
    expect(italian([showing(null), showing(0)])).toBeNull();
    expect(withLocale("it", () => withDuration("The Space Beinasco", [showing(0)]))).toBe("The Space Beinasco");
    expect(withLocale("it", () => withDuration("The Space Beinasco", [showing(134)]))).toBe("The Space Beinasco · 2h 14min");
  });
});
