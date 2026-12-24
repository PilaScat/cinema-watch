import { describe, expect, it } from "vitest";
import { createHunt, defaultConfig } from "../src/config.js";
import type { Config, Hunt, HuntEvent, HuntState, ShowingSnapshot, State } from "../src/model.js";
import { emptyHuntState } from "../src/round.js";
import type { HuntObservation } from "../src/runner.js";
import { emptyState } from "../src/state.js";
import {
  deliveryOf,
  digestDue,
  digestEntries,
  ERROR_WARNING_AFTER_MS,
  errorSinceOf,
  errorWarningDue,
  eventAllowed,
  finishedHuntIds,
  hallsToReconfirm,
  isActive,
  isDue,
  isMuted,
  isQuiet,
  MANUAL_REFRESH_MS,
  nextRoundAt,
  nextRunAt,
  notReceivingAfter,
  refreshedRecently,
  type Outcome,
} from "../src/watcher-rules.js";

const MINUTE = 60_000;
const ROME_NOON_DEC_1 = Date.parse("2026-12-01T11:00:00Z");

function config(mutate: (draft: Config) => void = () => undefined): Config {
  const draft = defaultConfig();
  mutate(draft);
  return draft;
}

function hunt(overrides: Partial<Hunt> = {}): Hunt {
  return {
    ...createHunt({ name: "Dune", theatres: ["uci-cinemas-verona"], movie: { kind: "slug", slugs: ["dune-parte-tre"] } }, defaultConfig().settings, () => 0.5),
    ...overrides,
  };
}

function huntState(overrides: Partial<HuntState> = {}): HuntState {
  return { ...emptyHuntState(), ...overrides };
}

function stateWith(id: string, overrides: Partial<HuntState> = {}, extra: Partial<State> = {}): State {
  return { ...emptyState(), hunts: { [id]: huntState(overrides) }, ...extra };
}

function showing(key: string): ShowingSnapshot {
  return {
    key,
    theatreSlug: "t",
    movieSlug: "m",
    movieTitle: "M",
    format: "IMAX",
    formatGroup: "IMAX",
    language: null,
    day: "2026-12-15",
    startsAt: "2026-12-15T20:30:00",
    time: "20:30",
    room: "Sala",
    cartUrl: "https://ucicinemas.it/x",
    hallKey: "1-2",
    screenName: "Sala",
    priceFrom: null,
    seats: null,
  };
}

describe("isActive and isMuted", () => {
  it("needs a hunt enabled and not archived", () => {
    expect(isActive(hunt())).toBe(true);
    expect(isActive(hunt({ enabled: false }))).toBe(false);
    expect(isActive(hunt({ archivedAt: "2026-12-01T00:00:00.000Z" }))).toBe(false);
  });

  it("is muted only strictly before the end of the mute", () => {
    expect(isMuted(huntState({ mutedUntil: null }), 100)).toBe(false);
    expect(isMuted(huntState({ mutedUntil: 101 }), 100)).toBe(true);
    expect(isMuted(huntState({ mutedUntil: 100 }), 100)).toBe(false);
  });
});

describe("eventAllowed", () => {
  const all = hunt();
  const none = hunt({
    notify: { newShowings: false, seatsFreed: false, lastSeats: false, cancelled: false, moved: false, movieAppeared: false, digest: false },
  });
  const events: HuntEvent[] = [
    { kind: "newShowing", showing: showing("a") },
    { kind: "seatsFreed", showing: showing("a"), groups: [] },
    { kind: "lastSeats", showing: showing("a"), freeInZone: 1 },
    { kind: "cancelled", showing: showing("a") },
    { kind: "moved", from: showing("a"), to: showing("b") },
    { kind: "movieAppeared", movie: { slug: "m", title: "M", poster: null }, theatreSlug: "t" },
  ];

  it("follows the switch of each kind", () => {
    expect(events.map((event) => eventAllowed(event, all))).toEqual([true, true, true, true, true, true]);
    expect(events.map((event) => eventAllowed(event, none))).toEqual([false, false, false, false, false, false]);
  });

  it("reads each kind from its own switch", () => {
    const flags = ["newShowings", "seatsFreed", "lastSeats", "cancelled", "moved", "movieAppeared"] as const;
    flags.forEach((flag, index) => {
      const only = hunt({ notify: { ...none.notify, [flag]: true } });
      expect(events.map((event) => eventAllowed(event, only))).toEqual(events.map((_, position) => position === index));
    });
  });
});

describe("nextRunAt", () => {
  it("adds the interval of the hunt or the default one, plus up to 10% of jitter", () => {
    const settings = config().settings;
    const own = hunt({ intervalMinutes: 10 });
    const fallback = hunt({ intervalMinutes: null });

    expect(nextRunAt(own, settings, 1000, 0)).toBe(1000 + 10 * MINUTE);
    expect(nextRunAt(own, settings, 1000, 1)).toBe(1000 + 11 * MINUTE);
    expect(nextRunAt(own, settings, 1000, 0.5)).toBe(1000 + Math.round(10.5 * MINUTE));
    expect(nextRunAt(fallback, settings, 0, 0)).toBe(settings.defaultIntervalMinutes * MINUTE);
  });
});

describe("isQuiet", () => {
  it("is false without quiet hours", () => {
    expect(isQuiet(config().settings, ROME_NOON_DEC_1)).toBe(false);
  });

  it("uses the Rome time, also across midnight", () => {
    const night = config((draft) => {
      draft.settings.quietHours = { from: "23:00", to: "07:59" };
    }).settings;
    expect(isQuiet(night, Date.parse("2026-12-01T22:30:00Z"))).toBe(true);
    expect(isQuiet(night, Date.parse("2026-12-01T21:59:00Z"))).toBe(false);
    expect(isQuiet(night, Date.parse("2026-12-02T06:59:00Z"))).toBe(true);
    expect(isQuiet(night, Date.parse("2026-12-02T07:00:00Z"))).toBe(false);
  });
});

describe("nextRoundAt", () => {
  const at = ROME_NOON_DEC_1;
  const roundOf = (overrides: Partial<Hunt>, next: number | null, mutate?: (draft: Config) => void, now = at) => {
    const followed = hunt(overrides);
    const state: State = { ...emptyState(), hunts: { [followed.id]: huntState({ nextRunAt: next }) } };
    return nextRoundAt([followed], config(mutate).settings, state, now);
  };
  const quietFrom = (from: string, to: string) => (draft: Config) => {
    draft.settings.quietHours = { from, to };
  };

  it("is the first round of the active hunts", () => {
    const [first, second] = [hunt({ id: "aaaaaaaa" }), hunt({ id: "bbbbbbbb" })];
    const paused = hunt({ id: "cccccccc", enabled: false });
    const state: State = { ...emptyState(), hunts: { aaaaaaaa: huntState({ nextRunAt: at + 9 * MINUTE }), bbbbbbbb: huntState({ nextRunAt: at + 4 * MINUTE }), cccccccc: huntState({ nextRunAt: at + MINUTE }) } };

    expect(nextRoundAt([first, second, paused], config().settings, state, at)).toBe(at + 4 * MINUTE);
  });

  it("does not exist without active hunts", () => {
    expect(nextRoundAt([], config().settings, emptyState(), at)).toBeNull();
    expect(roundOf({ enabled: false }, at + MINUTE)).toBeNull();
    expect(roundOf({ archivedAt: "2026-12-01T09:00:00.000Z" }, at + MINUTE)).toBeNull();
  });

  it("is now when it is late or was never planned", () => {
    expect(roundOf({}, at - 10 * MINUTE)).toBe(at);
    expect(roundOf({}, null)).toBe(at);
  });

  it("waits for the end of the quiet hours, across midnight and with the change of the clocks", () => {
    const evening = Date.parse("2026-12-01T22:50:00Z");
    const beforeWinterTime = Date.parse("2026-10-24T22:30:00Z");

    expect(roundOf({}, at + MINUTE, quietFrom("11:00", "14:30"))).toBe(Date.parse("2026-12-01T13:31:00Z"));
    expect(roundOf({}, evening + MINUTE, quietFrom("23:00", "07:59"), evening)).toBe(Date.parse("2026-12-02T07:00:00Z"));
    expect(roundOf({}, at + 12 * 60 * MINUTE, quietFrom("23:30", "07:59"))).toBe(Date.parse("2026-12-02T07:00:00Z"));
    expect(roundOf({}, beforeWinterTime, quietFrom("00:00", "08:00"), beforeWinterTime)).toBe(Date.parse("2026-10-25T07:01:00Z"));
    expect(roundOf({}, at + MINUTE, quietFrom("23:00", "07:59"))).toBe(at + MINUTE);
  });

  it("knows that the hour repeated in October is quiet twice", () => {
    const firstTime = Date.parse("2026-10-25T00:15:00Z");
    const secondTime = Date.parse("2026-10-25T01:15:00Z");
    const night = quietFrom("23:00", "02:30");

    expect(roundOf({}, firstTime, night, firstTime)).toBe(Date.parse("2026-10-25T00:31:00Z"));
    expect(roundOf({}, secondTime, night, secondTime)).toBe(Date.parse("2026-10-25T01:31:00Z"));
  });

  it("does not take the hour after the end for free when the quiet hours last almost all day", () => {
    const morning = Date.parse("2026-12-01T08:10:00Z");

    expect(roundOf({}, morning, quietFrom("09:00", "08:30"), morning)).toBe(Date.parse("2026-12-02T07:31:00Z"));
  });
});

describe("isDue", () => {
  const id = hunt().id;

  it("is due when never run or when the next run time has come", () => {
    expect(isDue(hunt(), emptyState(), 0)).toBe(true);
    expect(isDue(hunt(), stateWith(id, { nextRunAt: 100 }), 100)).toBe(true);
    expect(isDue(hunt(), stateWith(id, { nextRunAt: 101 }), 100)).toBe(false);
  });

  it("is never due for an inactive hunt", () => {
    expect(isDue(hunt({ enabled: false }), emptyState(), 0)).toBe(false);
  });
});

describe("refreshedRecently", () => {
  it("blocks a manual refresh for 30 seconds", () => {
    expect(refreshedRecently(huntState({ manualRunAt: null }), 0)).toBe(false);
    expect(refreshedRecently(huntState({ manualRunAt: 1000 }), 1000 + MANUAL_REFRESH_MS - 1)).toBe(true);
    expect(refreshedRecently(huntState({ manualRunAt: 1000 }), 1000 + MANUAL_REFRESH_MS)).toBe(false);
  });
});

describe("finishedHuntIds", () => {
  it("lists only active hunts with fixed dates that ended before today in Rome", () => {
    const ended = hunt({ id: "aaaaaaaa", window: { kind: "fixed", from: "2026-11-01", to: "2026-11-30" } });
    const today = hunt({ id: "bbbbbbbb", window: { kind: "fixed", from: "2026-11-01", to: "2026-12-01" } });
    const rolling = hunt({ id: "cccccccc", window: { kind: "next", days: 3 } });
    const archived = hunt({ id: "dddddddd", window: { kind: "fixed", from: "2026-11-01", to: "2026-11-02" }, archivedAt: "2026-11-03T00:00:00.000Z" });
    const cfg = config((draft) => {
      draft.hunts = [ended, today, rolling, archived];
    });

    expect(finishedHuntIds(cfg, ROME_NOON_DEC_1)).toEqual(["aaaaaaaa"]);
  });
});

describe("hallsToReconfirm", () => {
  function observation(changed: Array<{ showingKey: string; hallKey: string }>): HuntObservation {
    return { round: { now: new Date(0), showings: [], daysWithShowings: [], daysChecked: [], allKeys: [], moviesSeen: [] }, details: new Map(), errors: [], hallChanged: changed, unknownSeatTypes: [] };
  }

  it("adds only the changed halls that have their own zone, keeping the earlier ones sorted and once", () => {
    const zoned = hunt({ hallZones: { "1-2": { kind: "absolute", rows: ["F"], seatFrom: null, seatTo: null }, "1-9": { kind: "absolute", rows: ["A"], seatFrom: null, seatTo: null } } });
    const previous = huntState({ hallsToReconfirm: ["1-9"] });

    const result = hallsToReconfirm(zoned, previous, observation([{ showingKey: "1-100", hallKey: "1-2" }, { showingKey: "1-101", hallKey: "1-3" }, { showingKey: "1-102", hallKey: "1-9" }]));

    expect(result).toEqual(["1-2", "1-9"]);
  });
});

describe("deliveryOf", () => {
  const sent = (id: string): Outcome => ({ id, error: null, pictureError: null, isLost: false });
  const main = ["family", "home"] as const;
  const names = new Map<string, string>([[main[0], "Family"], [main[1], "Home"]]);
  const nameOf = (id: string): string => names.get(id) ?? "Friends";

  it("is delivered when one of the main destinations took the text, and names who failed", () => {
    expect(deliveryOf([{ ...sent("family"), error: "chat not found" }, sent("home")], [...main], nameOf)).toEqual({ delivered: true, errors: ["Family: chat not found"], pictureErrors: [] });
  });

  it("is not delivered when only an extra destination took it", () => {
    const results = [...main.map((id) => ({ ...sent(id), error: "refused" })), sent("friends")];

    expect(deliveryOf(results, [...main], nameOf)).toEqual({ delivered: false, errors: ["Family: refused", "Home: refused"], pictureErrors: [] });
  });

  it("is delivered when only the seat maps failed, and says it apart", () => {
    expect(deliveryOf([{ ...sent("home"), pictureError: "attachment too big" }], [...main], nameOf)).toEqual({ delivered: true, errors: [], pictureErrors: ["Home: attachment too big"] });
  });

  it("is not delivered without destinations", () => {
    expect(deliveryOf([], [...main], nameOf)).toEqual({ delivered: false, errors: [], pictureErrors: [] });
  });
});

describe("notReceivingAfter", () => {
  const [family, home] = ["family", "home"] as const;
  const result = (id: string, error: string | null, pictureError: string | null = null): Outcome => ({ id, error, pictureError, isLost: false });

  it("remembers since when a destination fails, with the last reason", () => {
    const first = notReceivingAfter({}, [result(family, "refused"), result(home, null)], 1000);
    const second = notReceivingAfter(first, [result(family, "chat not found")], 2000);

    expect(first).toEqual({ [family]: { since: 1000, reason: "refused", isLost: false } });
    expect(second).toEqual({ [family]: { since: 1000, reason: "chat not found", isLost: false } });
  });

  it("forgets it at the first text that arrives, and leaves the others alone", () => {
    const failing = notReceivingAfter({}, [result(family, "refused"), result(home, "refused")], 1000);

    expect(notReceivingAfter(failing, [result(family, null)], 2000)).toEqual({ [home]: { since: 1000, reason: "refused", isLost: false } });
  });

  it("knows when a device is lost, and forgets it with the next reason", () => {
    const lost = notReceivingAfter({}, [{ ...result(home, "over"), isLost: true }], 1000);

    expect(lost).toEqual({ [home]: { since: 1000, reason: "over", isLost: true } });
    expect(notReceivingAfter(lost, [result(home, "refused")], 2000)).toEqual({ [home]: { since: 1000, reason: "refused", isLost: false } });
  });

  it("does not count refused seat maps", () => {
    expect(notReceivingAfter({}, [result(home, null, "attachment too big")], 1000)).toEqual({});
  });
});

describe("errorWarningDue", () => {
  const at = ROME_NOON_DEC_1;

  const failing = { errorSince: at - ERROR_WARNING_AFTER_MS };

  it("warns once a Rome day, only with errors, a destination and no mute", () => {
    expect(errorWarningDue(huntState(failing), ["x"], at, true)).toBe(true);
    expect(errorWarningDue(huntState(failing), [], at, true)).toBe(false);
    expect(errorWarningDue(huntState(failing), ["x"], at, false)).toBe(false);
    expect(errorWarningDue(huntState({ ...failing, mutedUntil: at + 1 }), ["x"], at, true)).toBe(false);
    expect(errorWarningDue(huntState({ ...failing, errorNotifiedDay: "2026-12-01" }), ["x"], at, true)).toBe(false);
    expect(errorWarningDue(huntState({ ...failing, errorNotifiedDay: "2026-11-30" }), ["x"], at, true)).toBe(true);
  });

  it("waits until the errors have lasted 30 minutes", () => {
    expect(errorWarningDue(huntState(), ["x"], at, true)).toBe(false);
    expect(errorWarningDue(huntState({ errorSince: at }), ["x"], at, true)).toBe(false);
    expect(errorWarningDue(huntState({ errorSince: at - ERROR_WARNING_AFTER_MS + 1 }), ["x"], at, true)).toBe(false);
    expect(ERROR_WARNING_AFTER_MS).toBe(30 * 60_000);
  });
});

describe("errorSinceOf", () => {
  it("keeps the start of the errors and clears it on a clean round", () => {
    expect(errorSinceOf(huntState(), true, 500)).toBe(500);
    expect(errorSinceOf(huntState({ errorSince: 100 }), true, 500)).toBe(100);
    expect(errorSinceOf(huntState({ errorSince: 100 }), false, 500)).toBeNull();
  });
});

describe("digestEntries", () => {
  it("lists the active hunts, only those with the digest when asked, with their showings and mute", () => {
    const withDigest = hunt({ id: "aaaaaaaa" });
    const withoutDigest = hunt({ id: "bbbbbbbb", notify: { ...hunt().notify, digest: false } });
    const off = hunt({ id: "cccccccc", enabled: false });
    const cfg = config((draft) => {
      draft.hunts = [withDigest, withoutDigest, off];
    });
    const state = { ...emptyState(), hunts: { aaaaaaaa: huntState({ mutedUntil: 5, showings: { k: { ...showing("k"), firstSeenAt: 0, lastSeenAt: 0, missingRounds: 0, zoneSignature: null, okNotifiedAt: null, okBaseline: null, belowThreshold: false } } }) } };

    const digest = digestEntries(cfg, state, true);
    const all = digestEntries(cfg, state, false);

    expect(digest.map((entry) => [entry.hunt.id, entry.showings.length, entry.mutedUntil])).toEqual([["aaaaaaaa", 1, 5]]);
    expect(all.map((entry) => entry.hunt.id)).toEqual(["aaaaaaaa", "bbbbbbbb"]);
    expect(all[1]?.mutedUntil).toBeNull();
  });
});

describe("digestDue", () => {
  const cfg = config((draft) => {
    draft.settings.digest = { enabled: true, time: "20:00" };
  });
  const evening = Date.parse("2026-12-01T19:00:00Z");

  it("is due from the digest time, once a Rome day", () => {
    expect(digestDue(cfg, emptyState(), evening, true)).toBe(true);
    expect(digestDue(cfg, emptyState(), evening - 1, true)).toBe(false);
    expect(digestDue(cfg, { ...emptyState(), lastDigestDate: "2026-12-01" }, evening, true)).toBe(false);
    expect(digestDue(cfg, { ...emptyState(), lastDigestDate: "2026-11-30" }, evening, true)).toBe(true);
  });

  it("is never due when disabled or without a destination", () => {
    const disabled = config((draft) => {
      draft.settings.digest = { enabled: false, time: "20:00" };
    });
    expect(digestDue(disabled, emptyState(), evening, true)).toBe(false);
    expect(digestDue(cfg, emptyState(), evening, false)).toBe(false);
  });
});
