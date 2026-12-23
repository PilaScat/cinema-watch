import * as realFs from "node:fs/promises";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ConfigError,
  createHunt,
  DEFAULT_SETTINGS,
  defaultConfig,
  effectiveDestinations,
  exportConfig,
  huntInterval,
  importConfig,
  loadConfig,
  migrateConfig,
  newHuntId,
  parseConfig,
  saveConfig,
  issueLines,
  type ParseResult,
} from "../src/config.js";
import { telegramAddress } from "../src/apprise-address.js";
import { copy } from "../src/copy.js";
import type { AbsoluteZone, Config, Hunt } from "../src/model.js";
import { createStore, type StoreFs } from "../src/store.js";
import { fakeBotToken } from "./support/tokens.js";

const TOKEN = fakeBotToken(123456789, "a");
const OTHER_TOKEN = fakeBotToken(987654321, "b");
const MINE = telegramAddress(TOKEN, "-100123");
const THEIRS = telegramAddress(OTHER_TOKEN, "999");

function sequence(values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length] ?? 0;
}

function sampleHunt(random: () => number = sequence([0.1, 0.3, 0.5, 0.7, 0.9, 0.2, 0.4, 0.6])): Hunt {
  return createHunt(
    { name: "Dune", theatres: ["roma-parco-de-medici"], movie: { kind: "slug", slugs: ["dune-3"] } },
    DEFAULT_SETTINGS,
    random,
  );
}

describe("defaults", () => {
  it("exposes the default settings", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      notifications: [],
      publicUrl: null,
      defaultIntervalMinutes: 5,
      quietHours: null,
      digest: { enabled: true, time: "20:00" },
      albumSize: 3,
      defaultLastSeatsThreshold: 10,
      sellableTypes: ["STANDARD"],
      defaultZone: { kind: "relative", rowsFromPercent: 40, rowsToPercent: 85, centerPercent: 60 },
      home: null,
      radiusKm: null,
      t18Hosts: [],
      favouriteTheatres: [],
      language: "en",
      wallet: null,
    });
  });

  it("builds an empty default config with a fresh copy of the settings", () => {
    const config = defaultConfig();
    expect(config).toEqual({ schemaVersion: 6, settings: DEFAULT_SETTINGS, hunts: [] });
    config.settings.sellableTypes.push("X");
    expect(DEFAULT_SETTINGS.sellableTypes).toEqual(["STANDARD"]);
    expect(defaultConfig().settings.sellableTypes).toEqual(["STANDARD"]);
  });
});

describe("newHuntId", () => {
  it("builds 8 chars from the injected random", () => {
    const random = sequence([0, 1 / 36 + 0.001, 2 / 36 + 0.001, 10 / 36 + 0.001, 25 / 36 + 0.001, 26 / 36 + 0.001, 35 / 36 + 0.001, 9 / 36 + 0.001]);
    expect(newHuntId(random)).toBe("abckz09j");
  });

  it("uses Math.random by default and stays in the alphabet", () => {
    for (let i = 0; i < 50; i += 1) expect(newHuntId()).toMatch(/^[a-z0-9]{8}$/);
  });
});

describe("createHunt", () => {
  it("applies the defaults from the settings", () => {
    const settings = { ...DEFAULT_SETTINGS, defaultLastSeatsThreshold: 7, defaultZone: { kind: "relative", rowsFromPercent: 10, rowsToPercent: 90, centerPercent: 50 } as const };
    const hunt = createHunt(
      { name: "Dune", theatres: ["a-b"], movie: { kind: "slug", slugs: ["dune"] } },
      settings,
      sequence([0]),
    );
    expect(hunt).toEqual({
      id: "aaaaaaaa",
      name: "Dune",
      enabled: true,
      archivedAt: null,
      theatres: ["a-b"],
      movie: { kind: "slug", slugs: ["dune"] },
      formats: [],
      window: { kind: "next", days: 30 },
      timeFrom: null,
      timeTo: null,
      weekdays: null,
      dayTimes: {},
      languages: null,
      zone: { kind: "relative", rowsFromPercent: 10, rowsToPercent: 90, centerPercent: 50 },
      hallZones: {},
      together: 2,
      intervalMinutes: null,
      lastSeatsThreshold: 7,
      notify: {
        newShowings: true,
        seatsFreed: true,
        lastSeats: true,
        cancelled: true,
        moved: true,
        movieAppeared: true,
        digest: true,
      },
      extraNotifications: [],
    });
    expect(hunt.zone).not.toBe(settings.defaultZone);
  });

  it("lets the input override the defaults", () => {
    const hunt = createHunt(
      {
        name: "X",
        theatres: ["a"],
        movie: { kind: "title", words: ["dune"], confirmedSlugs: [] },
        enabled: false,
        together: 4,
        intervalMinutes: 15,
        weekdays: [6, 7],
        zone: { kind: "absolute", rows: ["F"], seatFrom: null, seatTo: null },
      },
      DEFAULT_SETTINGS,
      sequence([0.5]),
    );
    expect(hunt).toMatchObject({
      id: "ssssssss",
      enabled: false,
      together: 4,
      intervalMinutes: 15,
      weekdays: [6, 7],
      zone: { kind: "absolute", rows: ["F"], seatFrom: null, seatTo: null },
      lastSeatsThreshold: 10,
    });
  });
});

describe("huntInterval", () => {
  it("uses the hunt value, else the default", () => {
    const settings = { ...DEFAULT_SETTINGS, defaultIntervalMinutes: 9 };
    expect(huntInterval({ ...sampleHunt(), intervalMinutes: 15 }, settings)).toBe(15);
    expect(huntInterval({ ...sampleHunt(), intervalMinutes: null }, settings)).toBe(9);
  });
});

describe("effectiveDestinations", () => {
  function configWith(notifications: string[]): Config {
    const config = defaultConfig();
    config.settings.notifications = notifications;
    return config;
  }

  it("prefers the addresses saved in the UI, then APPRISE_URLS, then the Telegram variables", () => {
    const telegram = { TELEGRAM_TOKEN: OTHER_TOKEN, TELEGRAM_CHAT_ID: " 999 " };
    const both = { ...telegram, APPRISE_URLS: "ntfy://home, ntfy://home gotify://host/key" };

    expect(effectiveDestinations(configWith([MINE]), both)).toEqual({ addresses: [MINE], source: "config" });
    expect(effectiveDestinations(configWith([]), both)).toEqual({ addresses: ["ntfy://home", "gotify://host/key"], source: "APPRISE_URLS" });
    expect(effectiveDestinations(configWith([]), telegram)).toEqual({ addresses: [THEIRS], source: "TELEGRAM_TOKEN" });
  });

  it("has nowhere to send with blank variables or half of the Telegram ones", () => {
    const nowhere = { addresses: [], source: null };

    expect(effectiveDestinations(configWith([]), {})).toEqual(nowhere);
    expect(effectiveDestinations(configWith([]), { APPRISE_URLS: " ", TELEGRAM_TOKEN: "  ", TELEGRAM_CHAT_ID: "999" })).toEqual(nowhere);
    expect(effectiveDestinations(configWith([]), { TELEGRAM_TOKEN: OTHER_TOKEN })).toEqual(nowhere);
  });
});

function fullConfig(): Config {
  const config = defaultConfig();
  config.settings = {
    notifications: [MINE],
    publicUrl: "https://cinema.example.com:8080/app",
    defaultIntervalMinutes: 10,
    quietHours: { from: "23:00", to: "07:30" },
    digest: { enabled: false, time: "09:15" },
    albumSize: 5,
    defaultLastSeatsThreshold: 20,
    sellableTypes: ["STANDARD", "PREMIUM"],
    defaultZone: { kind: "absolute", rows: ["E", "F"], seatFrom: 3, seatTo: null },
    home: { lat: 45.4384, lon: 10.9916 },
    radiusKm: 80,
    t18Hosts: ["splendorbari.18tickets.it"],
    favouriteTheatres: ["uci-cinemas-verona", "webtic-5779"],
    language: "it",
    wallet: null,
  };
  config.hunts = [
    {
      ...sampleHunt(),
      window: { kind: "fixed", from: "2026-11-01", to: "2026-11-30" },
      timeFrom: "18:00",
      timeTo: "23:59",
      weekdays: [5, 6, 7],
      languages: ["it"],
      formats: ["IMAX"],
      hallZones: { "5116-12": { kind: "absolute", rows: ["H"], seatFrom: 2, seatTo: 9 } },
      extraNotifications: ["ntfy://friends", "tgram://TOKEN/@my_channel"],
      intervalMinutes: 1440,
      lastSeatsThreshold: 0,
      archivedAt: "2026-10-01T10:00:00.000Z",
    },
    {
      ...sampleHunt(sequence([0.8])),
      movie: { kind: "title", words: ["dune", "parte"], confirmedSlugs: ["dune-3"] },
      zone: { kind: "relative", rowsFromPercent: 0, rowsToPercent: 100, centerPercent: 1 },
      window: { kind: "next", days: 60 },
    },
  ];
  return config;
}

type Mutator = (config: Config) => void;

function inItalian(result: ParseResult): { ok: true; config: Config } | { ok: false; errors: string[] } {
  return result.ok ? result : { ok: false, errors: issueLines(result.issues, copy.validation) };
}

function parseMutated(mutate: Mutator): string[] {
  const config = structuredClone(fullConfig());
  mutate(config);
  const result = parseConfig(config);
  return result.ok ? [] : issueLines(result.issues, copy.validation);
}

function hunt(config: Config, index = 0): Hunt {
  const found = config.hunts[index];
  if (found === undefined) throw new Error("missing hunt");
  return found;
}

function loose(value: object): Record<string, unknown> {
  return value as Record<string, unknown>;
}

describe("parseConfig valid", () => {
  it("accepts the default config", () => {
    const config = defaultConfig();
    expect(parseConfig(config)).toEqual({ ok: true, config });
  });

  it("accepts a fully populated config at the boundaries and returns it unchanged", () => {
    const config = fullConfig();
    expect(parseConfig(structuredClone(config))).toEqual({ ok: true, config });
  });
});

describe("parseConfig invalid", () => {
  const absoluteZone: AbsoluteZone = { kind: "absolute", rows: ["A"], seatFrom: null, seatTo: null };
  const relative = (rowsFromPercent: number, rowsToPercent: number, centerPercent: number) =>
    ({ kind: "relative", rowsFromPercent, rowsToPercent, centerPercent }) as const;

  const cases: Array<[string, string, Mutator]> = [
    ["id uppercase", "hunts[0].id", (c) => void (hunt(c).id = "ABCDEFGH")],
    ["id short", "hunts[0].id", (c) => void (hunt(c).id = "abc")],
    ["duplicate ids", "hunts[1].id", (c) => void (hunt(c, 1).id = hunt(c, 0).id)],
    ["empty name", "hunts[0].name", (c) => void (hunt(c).name = "")],
    ["long name", "hunts[0].name", (c) => void (hunt(c).name = "x".repeat(81))],
    ["no theatres", "hunts[0].theatres", (c) => void (hunt(c).theatres = [])],
    ["bad theatre slug", "hunts[0].theatres[1]", (c) => void (hunt(c).theatres = ["ok", "Bad Slug"])],
    ["no movie slugs", "hunts[0].movie.slugs", (c) => void (hunt(c).movie = { kind: "slug", slugs: [] })],
    ["bad movie slug", "hunts[0].movie.slugs[0]", (c) => void (hunt(c).movie = { kind: "slug", slugs: ["A_B"] })],
    ["no title words", "hunts[1].movie.words", (c) => void (hunt(c, 1).movie = { kind: "title", words: [], confirmedSlugs: [] })],
    ["blank title word", "hunts[1].movie.words[0]", (c) => void (hunt(c, 1).movie = { kind: "title", words: [" "], confirmedSlugs: [] })],
    ["bad confirmed slug", "hunts[1].movie.confirmedSlugs[0]", (c) => void (hunt(c, 1).movie = { kind: "title", words: ["a"], confirmedSlugs: ["No Good"] })],
    ["unknown movie kind", "hunts[0].movie.kind", (c) => void (hunt(c).movie = { kind: "other" } as never)],
    ["fixed day impossible", "hunts[0].window.from", (c) => void (hunt(c).window = { kind: "fixed", from: "2026-02-30", to: "2026-03-01" })],
    ["fixed day format", "hunts[0].window.to", (c) => void (hunt(c).window = { kind: "fixed", from: "2026-02-01", to: "2026-2-1" })],
    ["fixed from after to", "hunts[0].window.to", (c) => void (hunt(c).window = { kind: "fixed", from: "2026-03-02", to: "2026-03-01" })],
    ["next days zero", "hunts[1].window.days", (c) => void (hunt(c, 1).window = { kind: "next", days: 0 })],
    ["next days 61", "hunts[1].window.days", (c) => void (hunt(c, 1).window = { kind: "next", days: 61 })],
    ["next days fractional", "hunts[1].window.days", (c) => void (hunt(c, 1).window = { kind: "next", days: 1.5 })],
    ["timeFrom 25:00", "hunts[0].timeFrom", (c) => void (hunt(c).timeFrom = "25:00")],
    ["timeTo no zero pad", "hunts[0].timeTo", (c) => void (hunt(c).timeTo = "9:00")],
    ["empty weekdays", "hunts[0].weekdays", (c) => void (hunt(c).weekdays = [])],
    ["weekday 0", "hunts[0].weekdays[0]", (c) => void (hunt(c).weekdays = [0])],
    ["weekday 8", "hunts[0].weekdays[0]", (c) => void (hunt(c).weekdays = [8])],
    ["duplicate weekdays", "hunts[0].weekdays", (c) => void (hunt(c).weekdays = [1, 1])],
    ["relative from after to", "hunts[1].zone", (c) => void (hunt(c, 1).zone = relative(60, 50, 50))],
    ["relative above 100", "hunts[1].zone.rowsToPercent", (c) => void (hunt(c, 1).zone = relative(0, 101, 50))],
    ["relative negative", "hunts[1].zone.rowsFromPercent", (c) => void (hunt(c, 1).zone = relative(-1, 50, 50))],
    ["center zero", "hunts[1].zone.centerPercent", (c) => void (hunt(c, 1).zone = relative(0, 50, 0))],
    ["absolute no rows", "hunts[0].zone.rows", (c) => void (hunt(c).zone = { ...absoluteZone, rows: [] })],
    ["absolute seats inverted", "hunts[0].zone", (c) => void (hunt(c).zone = { ...absoluteZone, seatFrom: 5, seatTo: 3 })],
    ["absolute seat zero", "hunts[0].zone.seatFrom", (c) => void (hunt(c).zone = { ...absoluteZone, seatFrom: 0 })],
    ["hallZones bad key", "hunts[0].hallZones", (c) => void (hunt(c).hallZones = { abc: absoluteZone })],
    ["hallZones relative value", "hunts[0].hallZones.1-2.kind", (c) => void (hunt(c).hallZones = { "1-2": relative(0, 1, 1) as never })],
    ["together 0", "hunts[0].together", (c) => void (hunt(c).together = 0)],
    ["together 11", "hunts[0].together", (c) => void (hunt(c).together = 11)],
    ["interval 0", "hunts[0].intervalMinutes", (c) => void (hunt(c).intervalMinutes = 0)],
    ["interval 1441", "hunts[0].intervalMinutes", (c) => void (hunt(c).intervalMinutes = 1441)],
    ["threshold -1", "hunts[0].lastSeatsThreshold", (c) => void (hunt(c).lastSeatsThreshold = -1)],
    ["threshold 501", "hunts[0].lastSeatsThreshold", (c) => void (hunt(c).lastSeatsThreshold = 501)],
    ["extra address without a service", "hunts[0].extraNotifications[0]", (c) => void (hunt(c).extraNotifications = ["abc"])],
    ["extra address that reads a file", "hunts[0].extraNotifications[1]", (c) => void (hunt(c).extraNotifications = ["ntfy://a", "ntfy://b?template=/data/config.json"])],
    ["notify flag not boolean", "hunts[0].notify.digest", (c) => void (hunt(c).notify.digest = "yes" as never)],
    ["archivedAt number", "hunts[0].archivedAt", (c) => void (hunt(c).archivedAt = 5 as never)],
    ["address with a space", "settings.notifications[0]", (c) => void (c.settings.notifications = ["ntfy://a b"])],
    ["two addresses in one", "settings.notifications[0]", (c) => void (c.settings.notifications = ["ntfy://a,ntfy://b"])],
    ["address over 500 characters", "settings.notifications[0]", (c) => void (c.settings.notifications = [`ntfy://${"a".repeat(494)}`])],
    ["21 addresses", "settings.notifications", (c) => void (c.settings.notifications = Array.from({ length: 21 }, (_, index) => `ntfy://topic${index}`))],
    ["publicUrl ftp", "settings.publicUrl", (c) => void (c.settings.publicUrl = "ftp://x.com")],
    ["publicUrl credentials", "settings.publicUrl", (c) => void (c.settings.publicUrl = "https://u:p@x.com")],
    ["publicUrl garbage", "settings.publicUrl", (c) => void (c.settings.publicUrl = "not a url")],
    ["default interval 0", "settings.defaultIntervalMinutes", (c) => void (c.settings.defaultIntervalMinutes = 0)],
    ["default interval 1441", "settings.defaultIntervalMinutes", (c) => void (c.settings.defaultIntervalMinutes = 1441)],
    ["quiet hours bad", "settings.quietHours.to", (c) => void (c.settings.quietHours = { from: "22:00", to: "7am" })],
    ["digest time bad", "settings.digest.time", (c) => void (c.settings.digest.time = "24:00")],
    ["album 0", "settings.albumSize", (c) => void (c.settings.albumSize = 0)],
    ["album 11", "settings.albumSize", (c) => void (c.settings.albumSize = 11)],
    ["threshold default 501", "settings.defaultLastSeatsThreshold", (c) => void (c.settings.defaultLastSeatsThreshold = 501)],
    ["no sellable types", "settings.sellableTypes", (c) => void (c.settings.sellableTypes = [])],
    ["default zone invalid", "settings.defaultZone.centerPercent", (c) => void (c.settings.defaultZone = relative(0, 1, 101))],
    ["unknown root key", "extra", (c) => void (loose(c)["extra"] = 1)],
    ["unknown settings key", "settings.extra", (c) => void (loose(c.settings)["extra"] = 1)],
    ["unknown hunt key", "hunts[0].extra", (c) => void (loose(hunt(c))["extra"] = 1)],
    ["unknown zone key", "hunts[0].zone.extra", (c) => void (loose(hunt(c).zone)["extra"] = 1)],
  ];

  it.each(cases)("%s reports %s", (_name, path, mutate) => {
    const errors = parseMutated(mutate);
    expect(errors.some((error) => error.startsWith(`${path}:`))).toBe(true);
  });

  it("writes short Italian messages", () => {
    expect(parseMutated((c) => void (hunt(c).name = ""))).toEqual(["hunts[0].name: da 1 a 80 caratteri"]);
    expect(parseMutated((c) => void (loose(c.settings)["extra"] = 1))).toEqual(["settings.extra: chiave sconosciuta"]);
    expect(parseMutated((c) => void (hunt(c).together = "2" as never))).toEqual(["hunts[0].together: tipo non valido"]);
  });

  it("collects several errors at once", () => {
    const errors = parseMutated((c) => {
      hunt(c).name = "";
      c.settings.albumSize = 0;
    });
    expect(errors).toHaveLength(2);
  });

  it("rejects non objects with a root error", () => {
    expect(inItalian(parseConfig(null))).toEqual({ ok: false, errors: ["(radice): tipo non valido"] });
    expect(parseConfig("x")).toMatchObject({ ok: false });
  });
});

describe("migration and versions", () => {
  it("treats a missing schemaVersion as version 1 and brings it to the current one", () => {
    const { home, radiusKm, t18Hosts, ...settings } = DEFAULT_SETTINGS;
    const input = { settings, hunts: [] };
    expect(migrateConfig(input)).toEqual({ schemaVersion: 6, settings: { ...settings, home: null, radiusKm: null, t18Hosts: [] }, hunts: [] });
    expect(t18Hosts).toEqual([]);
    expect(input).not.toHaveProperty("schemaVersion");
    expect([home, radiusKm]).toEqual([null, null]);
  });

  it("adds home and radius to a version 1 config without touching the rest", () => {
    const { home, radiusKm, t18Hosts, ...settings } = DEFAULT_SETTINGS;
    const v1 = { schemaVersion: 1, settings: { ...settings, publicUrl: "https://cw.example" }, hunts: [] };
    const result = parseConfig(v1);
    expect(result.ok).toBe(true);
    expect(result.ok ? result.config.settings : null).toEqual({ ...settings, publicUrl: "https://cw.example", home: null, radiusKm: null, t18Hosts });
    expect(result.ok ? result.config.schemaVersion : null).toBe(6);
    expect(v1.settings).not.toHaveProperty("home");
    expect([home, radiusKm]).toEqual([null, null]);
  });

  it("leaves current versions and non objects alone", () => {
    const config = defaultConfig();
    expect(migrateConfig(config)).toEqual(config);
    expect(migrateConfig(null)).toBeNull();
    expect(migrateConfig([1])).toEqual([1]);
  });

  it("parses a config saved without schemaVersion", () => {
    const result = parseConfig({ settings: DEFAULT_SETTINGS, hunts: [] });
    expect(result).toEqual({ ok: true, config: defaultConfig() });
  });

  it("adds the 18Tickets cinemas to a version 2 config and refuses addresses outside 18Tickets", () => {
    const { t18Hosts, ...settings } = DEFAULT_SETTINGS;
    const result = parseConfig({ schemaVersion: 2, settings, hunts: [] });
    const outside = parseConfig({ ...defaultConfig(), settings: { ...DEFAULT_SETTINGS, t18Hosts: ["evil.example.com"] } });

    expect(result.ok ? result.config : null).toEqual({ schemaVersion: 6, settings: { ...settings, t18Hosts }, hunts: [] });
    expect(inItalian(outside)).toEqual({ ok: false, errors: ["settings.t18Hosts[0]: indirizzi del tipo nomecinema.18tickets.it"] });
  });

  it("gives every hunt of a version 3 config no times of its own, leaving the rest as it was", () => {
    const { dayTimes, ...withoutDayTimes } = sampleHunt();
    const result = parseConfig({ ...defaultConfig(), schemaVersion: 3, hunts: [{ ...withoutDayTimes, timeFrom: "19:00" }] });

    expect(dayTimes).toEqual({});
    expect(result.ok ? result.config.hunts[0] : null).toEqual({ ...withoutDayTimes, timeFrom: "19:00", dayTimes: {} });
    expect(result.ok ? result.config.schemaVersion : null).toBe(6);
  });

  it("keeps the messages in Italian for a version 4 config, and starts a new one in English", () => {
    const { language, ...settings } = DEFAULT_SETTINGS;
    const migrated = parseConfig({ schemaVersion: 4, settings, hunts: [] });
    const unknown = parseConfig({ ...defaultConfig(), settings: { ...DEFAULT_SETTINGS, language: "fr" } });

    expect(language).toBe("en");
    expect(migrated.ok ? migrated.config : null).toEqual({ schemaVersion: 6, settings: { ...settings, language: "it" }, hunts: [] });
    expect(inItalian(unknown)).toEqual({ ok: false, errors: ["settings.language: valore non ammesso"] });
  });

  it("starts a version 5 config with no favourite cinemas, and refuses one that is not a cinema", () => {
    const { favouriteTheatres, ...settings } = DEFAULT_SETTINGS;
    const migrated = parseConfig({ schemaVersion: 5, settings, hunts: [] });
    const wrong = parseConfig({ ...defaultConfig(), settings: { ...DEFAULT_SETTINGS, favouriteTheatres: ["../etc"] } });

    expect(favouriteTheatres).toEqual([]);
    expect(migrated.ok ? migrated.config.settings.favouriteTheatres : null).toEqual([]);
    expect(wrong.ok ? [] : wrong.issues.map((issue) => issue.path)).toEqual(["settings.favouriteTheatres[0]"]);
  });

  it("turns the token and the chats of a version 5 config into addresses", () => {
    const { notifications, ...settings } = DEFAULT_SETTINGS;
    const { extraNotifications, ...huntBefore } = sampleHunt();
    const version5 = (telegram: unknown, extraChatIds: unknown) => ({ schemaVersion: 5, settings: { ...settings, telegram }, hunts: [{ ...huntBefore, extraChatIds }] });
    const addressesOf = (json: unknown) => {
      const result = parseConfig(json);
      return result.ok ? [result.config.settings.notifications, result.config.hunts[0]?.extraNotifications] : result.issues;
    };

    expect([notifications, extraNotifications]).toEqual([[], []]);
    expect(parseConfig(version5({ token: TOKEN, chatId: "-100123" }, ["-100456", "@my_channel"]))).toEqual({
      ok: true,
      config: {
        schemaVersion: 6,
        settings: { ...settings, notifications: [`tgram://${TOKEN}/-100123`] },
        hunts: [{ ...huntBefore, extraNotifications: [`tgram://${TOKEN}/-100456`, `tgram://${TOKEN}/@my_channel`] }],
      },
    });
    expect(addressesOf(version5({ token: null, chatId: "-100123" }, ["-100456"]))).toEqual([[], []]);
    expect(addressesOf(version5({ token: TOKEN, chatId: null }, ["-100456"]))).toEqual([[], [`tgram://${TOKEN}/-100456`]]);
  });

  it("accepts times of their own on chosen days and refuses empty, malformed or unchosen ones", () => {
    const withTimes = (hunt: Partial<Hunt>) => parseConfig({ ...defaultConfig(), hunts: [{ ...sampleHunt(), ...hunt }] });

    expect(withTimes({ timeFrom: "19:00", dayTimes: { "6": { from: "15:00", to: null }, "7": { from: "15:00", to: "23:00" } } }).ok).toBe(true);
    expect(withTimes({ weekdays: [6, 7], dayTimes: { "6": { from: "15:00", to: null } } }).ok).toBe(true);
    expect(inItalian(withTimes({ dayTimes: { "6": { from: null, to: null } } }))).toEqual({ ok: false, errors: ["hunts[0].dayTimes.6: indicare almeno Dalle o Alle"] });
    expect(inItalian(withTimes({ dayTimes: { "6": { from: "25:00", to: null } } }))).toEqual({ ok: false, errors: ["hunts[0].dayTimes.6.from: formato HH:MM"] });
    expect(withTimes({ dayTimes: { "8": { from: "15:00", to: null } } }).ok).toBe(false);
    expect(inItalian(withTimes({ weekdays: [1, 2], dayTimes: { "6": { from: "15:00", to: null } } }))).toEqual({ ok: false, errors: ["hunts[0].dayTimes.6: orario per un giorno non scelto"] });
  });

  it("rejects a version newer than the app", () => {
    expect(inItalian(parseConfig({ ...defaultConfig(), schemaVersion: 7 }))).toEqual({
      ok: false,
      errors: ["schemaVersion: versione più recente dell'app"],
    });
  });

  it("rejects a non numeric version as a type error", () => {
    expect(inItalian(parseConfig({ ...defaultConfig(), schemaVersion: "1" }))).toEqual({
      ok: false,
      errors: ["schemaVersion: valore non ammesso"],
    });
  });
});

describe("home and radius", () => {
  function withSettings(patch: Partial<Config["settings"]>): unknown {
    const config = defaultConfig();
    return { ...config, settings: { ...config.settings, ...patch } };
  }

  it("accepts a home position and a radius", () => {
    const result = parseConfig(withSettings({ home: { lat: 45.4384, lon: 10.9916 }, radiusKm: 60 }));
    expect(result.ok ? result.config.settings.home : null).toEqual({ lat: 45.4384, lon: 10.9916 });
    expect(result.ok ? result.config.settings.radiusKm : null).toBe(60);
  });

  it("refuses coordinates out of range and a radius out of 1-1000", () => {
    expect(inItalian(parseConfig(withSettings({ home: { lat: 91, lon: 10 } })))).toEqual({ ok: false, errors: ["settings.home.lat: latitudine da -90 a 90"] });
    expect(inItalian(parseConfig(withSettings({ home: { lat: 45, lon: -181 } })))).toEqual({ ok: false, errors: ["settings.home.lon: longitudine da -180 a 180"] });
    expect(inItalian(parseConfig(withSettings({ radiusKm: 0 })))).toEqual({ ok: false, errors: ["settings.radiusKm: intero da 1 a 1000"] });
    expect(parseConfig(withSettings({ radiusKm: 1001 }))).toMatchObject({ ok: false });
  });
});

describe("exportConfig and importConfig", () => {
  const LF = String.fromCharCode(10);

  const ALL = { credentials: true };
  const NOTHING = { credentials: false };
  const WALLET = { issuerId: "3388000000022222222", clientEmail: "cw@example.iam.gserviceaccount.com", privateKey: "-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----\n" };

  function withSecrets(address: string, wallet: Config["settings"]["wallet"] = null): Config {
    const config = fullConfig();
    config.settings.notifications = [address];
    config.settings.wallet = wallet;
    hunt(config).extraNotifications = [`${address}5`];
    return config;
  }

  it("exports indented json without the addresses and the Google key unless asked, leaving the config as it was", () => {
    const config = withSecrets(MINE, WALLET);
    const text = exportConfig(config, NOTHING);
    const parsed = JSON.parse(text) as Config;

    expect(text.split(LF)[1]).toBe('  "schemaVersion": 6,');
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("PRIVATE KEY");
    expect([parsed.settings.notifications, parsed.settings.wallet, parsed.hunts.map((item) => item.extraNotifications)]).toEqual([[], null, [[], []]]);
    expect(config).toEqual(withSecrets(MINE, WALLET));
  });

  it("exports the addresses and the Google key when asked", () => {
    const config = withSecrets(MINE, WALLET);

    expect(JSON.parse(exportConfig(config, ALL))).toEqual(config);
  });

  it("keeps the current addresses and key when the file has none, hunt by hunt", () => {
    const current = withSecrets(THEIRS, WALLET);

    expect(importConfig(current, exportConfig(withSecrets(MINE), NOTHING))).toEqual({ ok: true, config: current });
  });

  it("keeps the current addresses when the keys are absent, and gives none to a hunt it does not know", () => {
    const raw = JSON.parse(exportConfig(fullConfig(), NOTHING)) as { settings: Record<string, unknown>; hunts: Array<Record<string, unknown>> };
    delete raw.settings["notifications"];
    for (const item of raw.hunts) delete item["extraNotifications"];
    const [, second] = raw.hunts;
    if (second) second["id"] = "zzzzzzzz";
    const result = importConfig(withSecrets(THEIRS), JSON.stringify(raw));

    expect(result.ok && result.config.settings.notifications).toEqual([THEIRS]);
    expect(result.ok && result.config.hunts.map((item) => item.extraNotifications)).toEqual([[`${THEIRS}5`], []]);
  });

  it("takes the imported addresses when present", () => {
    const result = importConfig(withSecrets(THEIRS), exportConfig(withSecrets(MINE), ALL));

    expect(result).toEqual({ ok: true, config: withSecrets(MINE) });
  });

  it("keeps the current addresses when importing a version 5 export without the token", () => {
    const { notifications: _addresses, ...settings } = DEFAULT_SETTINGS;
    const version5 = { schemaVersion: 5, settings: { ...settings, telegram: { token: null, chatId: "-100123" } }, hunts: [] };
    const result = importConfig(withSecrets(THEIRS), JSON.stringify(version5));

    expect(result.ok && result.config.settings.notifications).toEqual([THEIRS]);
  });

  it("rejects unknown keys", () => {
    const raw = JSON.parse(exportConfig(fullConfig(), ALL)) as Record<string, unknown>;
    raw["surprise"] = true;
    expect(inItalian(importConfig(defaultConfig(), JSON.stringify(raw)))).toEqual({
      ok: false,
      errors: ["surprise: chiave sconosciuta"],
    });
  });

  it("rejects invalid json", () => {
    expect(inItalian(importConfig(defaultConfig(), "{nope"))).toEqual({ ok: false, errors: ["JSON non valido"] });
  });

  it("rejects files over 1 MB", () => {
    const padding = " ".repeat(1024 * 1024);
    const result = importConfig(defaultConfig(), exportConfig(defaultConfig(), ALL) + padding);
    expect(inItalian(result)).toEqual({ ok: false, errors: ["file oltre 1 MB"] });
  });

  it("accepts a file of exactly 1 MB", () => {
    const text = exportConfig(defaultConfig(), ALL);
    const padded = text + " ".repeat(1024 * 1024 - Buffer.byteLength(text));
    expect(importConfig(defaultConfig(), padded).ok).toBe(true);
  });

  it("rejects duplicate ids and a future version", () => {
    const config = fullConfig();
    hunt(config, 1).id = hunt(config, 0).id;
    expect(inItalian(importConfig(defaultConfig(), JSON.stringify(config)))).toEqual({
      ok: false,
      errors: ["hunts[1].id: id ripetuto"],
    });
    const future = { ...defaultConfig(), schemaVersion: 9 };
    expect(importConfig(defaultConfig(), JSON.stringify(future)).ok).toBe(false);
  });

  it("rejects a non object document", () => {
    expect(importConfig(defaultConfig(), "[1]")).toMatchObject({ ok: false });
    expect(importConfig(defaultConfig(), "null")).toMatchObject({ ok: false });
  });
});

describe("loadConfig and saveConfig", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "cw-config-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("creates and saves the default config in an empty folder", async () => {
    const config = await loadConfig(createStore(dir));
    expect(config).toEqual(defaultConfig());
    expect(JSON.parse(await readFile(join(dir, "config.json"), "utf8"))).toEqual(defaultConfig());
  });

  it.skipIf(process.platform === "win32")("saves the config with mode 0600", async () => {
    await saveConfig(createStore(dir), defaultConfig());
    expect((await stat(join(dir, "config.json"))).mode & 0o777).toBe(0o600);
  });

  it("round-trips a saved config", async () => {
    const store = createStore(dir);
    await saveConfig(store, fullConfig());
    expect(await loadConfig(store)).toEqual(fullConfig());
  });

  it("loads a file written before schemaVersion existed", async () => {
    await writeFile(join(dir, "config.json"), JSON.stringify({ settings: DEFAULT_SETTINGS, hunts: [] }));
    expect(await loadConfig(createStore(dir))).toEqual(defaultConfig());
  });

  describe("a file of an older version", () => {
    const { notifications: _addresses, ...settings } = DEFAULT_SETTINGS;
    const version5 = JSON.stringify({ schemaVersion: 5, settings: { ...settings, telegram: { token: TOKEN, chatId: "-100123" } }, hunts: [] });
    const saved = async (): Promise<Config> => JSON.parse(await readFile(join(dir, "config.json"), "utf8")) as Config;

    it("is saved in the current version, keeping one copy of it", async () => {
      await writeFile(join(dir, "config.json"), version5);

      const first = await loadConfig(createStore(dir));
      const second = await loadConfig(createStore(dir));

      expect(first.settings.notifications).toEqual([MINE]);
      expect(second).toEqual(first);
      expect(await saved()).toEqual(first);
      expect((await readdir(dir)).sort()).toEqual(["config.json", "config.json.bak-v5"]);
      expect(await readFile(join(dir, "config.json.bak-v5"), "utf8")).toBe(version5);
    });

    it("stays as it is when asked not to touch it", async () => {
      await writeFile(join(dir, "config.json"), version5);

      const config = await loadConfig(createStore(dir), { upgradeFile: false });

      expect(config.settings.notifications).toEqual([MINE]);
      expect(await readdir(dir)).toEqual(["config.json"]);
      expect(await readFile(join(dir, "config.json"), "utf8")).toBe(version5);
    });

    it("is not copied when it is already the current version", async () => {
      await saveConfig(createStore(dir), fullConfig());
      await loadConfig(createStore(dir));

      expect(await readdir(dir)).toEqual(["config.json"]);
    });
  });

  it("backs up a corrupt file under the hash of its content and throws a clear ConfigError", async () => {
    await writeFile(join(dir, "config.json"), "{broken");
    const failure = loadConfig(createStore(dir));
    await expect(failure).rejects.toBeInstanceOf(ConfigError);
    await expect(failure).rejects.toThrow("config.json.bak-be302461cda2");
    await expect(failure).rejects.toThrow("non è JSON valido");
    expect((await readdir(dir)).sort()).toEqual(["config.json", "config.json.bak-be302461cda2"]);
    expect(await readFile(join(dir, "config.json.bak-be302461cda2"), "utf8")).toBe("{broken");
  });

  it("backs up an invalid file and reports the field errors", async () => {
    const config = defaultConfig();
    config.settings.albumSize = 0;
    await writeFile(join(dir, "config.json"), JSON.stringify(config));
    const failure = loadConfig(createStore(dir));
    await expect(failure).rejects.toThrow("settings.albumSize: intero da 1 a 10");
    expect((await readdir(dir)).filter((name) => /^config\.json\.bak-[0-9a-f]{12}$/.test(name))).toHaveLength(1);
  });

  it("keeps a single copy when the same broken file is loaded again and again", async () => {
    await writeFile(join(dir, "config.json"), "x");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(loadConfig(createStore(dir))).rejects.toBeInstanceOf(ConfigError);
    }
    expect((await readdir(dir)).filter((name) => name.startsWith("config.json.bak-"))).toHaveLength(1);
  });

  it("passes unexpected store failures through", async () => {
    const fs = { ...realFs, readFile: () => Promise.reject(new Error("disk boom")) } as unknown as StoreFs;
    await expect(loadConfig(createStore(dir, { fs }))).rejects.toMatchObject({ name: "StoreError", kind: "io" });
  });

  it("names its errors", () => {
    expect(new ConfigError("x").name).toBe("ConfigError");
  });
});
