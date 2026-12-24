import { createApprise, type AppriseMessage, type AppriseRunner } from "./apprise.js";
import { addressId, secretsOf } from "./apprise-address.js";
import { createTtlCache } from "./cache.js";
import { createDurationLookup } from "./tickets/duration.js";
import { createTicketStore, type TicketStore } from "./tickets/store.js";
import { setMessageLocale } from "./i18n/messages.js";
import {
  ConfigError,
  effectiveDestinations,
  exportConfig,
  importConfig,
  loadConfig,
  parseConfig,
  saveConfig,
  type ConfigIssue,
  type Destinations,
  type ParseResult,
} from "./config.js";
import { copy } from "./copy.js";
import { romeNow, romeToday } from "./dates.js";
import { createDayProgramme, recording } from "./day-programme.js";
import { addressDestination, createDestinationStore, destinationNames, NO_EDITS, renamedDestinations, viewsOf, type DestinationEdits, type DestinationView } from "./destinations.js";
import { createDevices, type NewDevice } from "./devices.js";
import { escapeHtml, plainText } from "./format.js";
import { createEventLog, type EventEntry } from "./events.js";
import { createFileHallStore } from "./hall-store.js";
import { createHistory, type HistoryPoint } from "./history.js";
import { createGuardedFetch, createHttpClient } from "./http.js";
import { HUNT_ID } from "./keys.js";
import { createLogger, redact, type Logger } from "./log.js";
import { expiredHistoryKeys, prunedState, releaseTag, versionCheckDue } from "./maintenance.js";
import type { Config, Hunt, HuntEvent, HuntState, RoundMessage, State } from "./model.js";
import { composeDigest, composeRound, noteOf, plainLink, telegramLink, type DigestEntry } from "./notify.js";
import { renderPhotos } from "./photos.js";
import { diffRound, snapshotOf } from "./round.js";
import { roundEntries } from "./round-log.js";
import { observeHunt, zoneFor, type HuntObservation, type SeatDetail } from "./runner.js";
import { createCircuits } from "./circuits/index.js";
import { createUciCircuit, createWebticCircuit, parseLegacyKey, type LegacyCaches } from "./circuits/legacy.js";
import { T18_SEED_HOSTS } from "./circuits/t18-hosts.js";
import {
  buildT18Venues,
  createPacer,
  createT18Circuit,
  createT18Client,
  isT18Key,
  loadT18Venues,
  moviesOfHome,
  saveT18Venues,
  t18Slug,
  t18VenuesDue,
  type T18Home,
  type T18VenueList,
} from "./circuits/t18.js";
import {
  buildSpaceVenues,
  createSpaceCircuit,
  createSpaceClient,
  isSpaceKey,
  loadSpaceVenues,
  saveSpaceVenues,
  SPACE_SITE,
  spaceSlug,
  spaceVenuesDue,
  type SpaceFilm,
  type SpaceSeats,
  type SpaceVenueList,
} from "./circuits/the-space.js";
import { analyzeSeats } from "./seats.js";
import { huntStateOf, loadState, saveState } from "./state.js";
import { createStore } from "./store.js";
import type { CatalogMovie, Chain, IsoDay, MovieTheatre, Occupancy, PerformanceInfo, Showing, Theatre } from "./types.js";
import { createUciClient, UCI_API_BASE } from "./uci.js";
import {
  deliveryOf,
  failuresOf,
  notReceivingAfter,
  digestDue,
  digestEntries,
  errorSinceOf,
  errorWarningDue,
  eventAllowed,
  finishedHuntIds,
  hallsToReconfirm,
  isActive,
  isDue,
  isMuted,
  isQuiet,
  nextRunAt,
  MANUAL_REFRESH_MS,
  refreshedRecently,
  type Delivery,
  type Outcome,
} from "./watcher-rules.js";
import { loadVenueList, mergeCatalogs, probeVenues, saveVenueList, venuesDue, venuesWithMovie, venueTheatres, type VenueList } from "./venues.js";
import type { Subscription } from "./web-push.js";
import { createSeatClient } from "./webtic.js";
import { createWebticDirectClient, localIdOfSlug, moviesOf, WEBTIC_DIRECT_BASE, webticSlug, type WebticVenue } from "./webtic-direct.js";

const MINUTE = 60_000;
const CACHE_TTL_MS = MINUTE;
const PERFORMANCE_TTL_MS = 24 * 60 * MINUTE;
const LOG_SECRET_LENGTH = 12;
const PROGRAMMING_TTL_MS = 10 * MINUTE;
const CATALOG_TTL_MS = 60 * MINUTE;
const DEFAULT_TOGETHER = 2;
const VENUE_RETRY_MS = 60 * MINUTE;
const DAY_RETRY_MS = 10 * MINUTE;
const T18_PAGE_INTERVAL_MS = 10_000;
const T18_COOLDOWN_MS = MINUTE;
const T18_THEATERS_TTL_MS = 24 * 60 * MINUTE;
const VENUE_TIMEOUT_MS = 30_000;
const SENT: Delivery = { delivered: true, errors: [], pictureErrors: [] };
const RELEASES_URL = "https://api.github.com/repos/PilaScat/cinema-watch/releases/latest";

export interface WatcherOptions {
  dataDir: string;
  version: string;
  fetch?: typeof fetch;
  now?: () => number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  env?: NodeJS.ProcessEnv;
  logSink?: (line: string) => void;
  outbox?: (message: RoundMessage, photos: Map<string, Uint8Array>) => Promise<void>;
  apprise?: AppriseRunner;
}

export interface RunReport {
  huntId: string;
  events: number;
  error: string | null;
  skipped: boolean;
}

export interface SendOutcome {
  ok: boolean;
  problems: string[];
}

export interface HallView extends SeatDetail {
  performance: PerformanceInfo;
  chain: Chain;
  cartUrl(movieSlug: string | undefined): string | null;
}

export interface VenueStatus {
  checkedAt: number | null;
  probing: boolean;
  venues: number;
}

export interface ProgrammingRead {
  readAt: number;
  failed: boolean;
}

export interface WatcherServices {
  theatres(): Promise<Theatre[]>;
  programming(theatreSlug: string, options?: { fresh?: boolean }): Promise<Map<IsoDay, Showing[]>>;
  markOpened(theatreSlug: string): void;
  programmingRead(theatreSlug: string): ProgrammingRead | null;
  movieTheatres(movieSlug: string): Promise<MovieTheatre[]>;
  movies(): Promise<CatalogMovie[]>;
  hall(showingKey: string, huntId?: string, theatreSlug?: string): Promise<HallView>;
  venueStatus(): VenueStatus;
}

export type DeviceState = "listening" | "lost" | "unknown";

export interface WatcherDevices {
  views(): DestinationView[];
  key(): Promise<string>;
  state(endpoint: string): { state: DeviceState; id: string | null };
  add(device: NewDevice): Promise<void>;
  renew(endpoint: string, subscription: Subscription): Promise<boolean>;
}

export interface Watcher {
  tick(): Promise<void>;
  saveConfig(next: Config | ((current: Config) => Config), edits?: DestinationEdits): Promise<ParseResult>;
  importConfig(text: string): Promise<ParseResult>;
  exportConfig(include: { credentials: boolean }): string;
  sendTest(destinationId: string): Promise<SendOutcome>;
  sendTicket(card: Uint8Array, caption: string): Promise<SendOutcome>;
  tickets: TicketStore;
  sendSnapshot(huntId: string): Promise<boolean>;
  services: WatcherServices;
  runNow(huntId?: string): Promise<RunReport[]>;
  mute(huntId: string, durationMs: number): Promise<void>;
  pause(huntId: string): Promise<void>;
  resume(huntId: string): Promise<void>;
  markBought(huntId: string): Promise<void>;
  restore(huntId: string): Promise<void>;
  setFavourite(theatreSlug: string, favourite: boolean): Promise<void>;
  confirmMovie(huntId: string, slug: string): Promise<void>;
  confirmHallZone(huntId: string, hallKey: string): Promise<void>;
  close(): Promise<void>;
  summaries(huntIds?: string[]): DigestEntry[];
  destinations(): Destinations;
  destinationViews(addresses: string[]): DestinationView[];
  hasDestination(): boolean;
  devices: WatcherDevices;
  huntById(id: string): Hunt | null;
  history(key: string): Promise<HistoryPoint[]>;
  events(limit?: number): Promise<EventEntry[]>;
  config(): Config;
  state(): State;
  logger: Logger;
}

function hostOf(url: string): string {
  return new URL(url).hostname;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleepUnlessClosed(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export async function createWatcher(options: WatcherOptions): Promise<Watcher> {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const env = options.env ?? process.env;
  const store = createStore(options.dataDir);
  const dryRun = options.outbox !== undefined;
  let config = await loadConfig(store, { upgradeFile: !dryRun });
  setMessageLocale(config.settings.language);
  let state = await loadState(store, now);
  const tickets = createTicketStore(store, now, random);
  let queue: Promise<unknown> = Promise.resolve();
  const knownUnknownTypes = new Set<string>();
  const apprise = createApprise(options.apprise ? { run: options.apprise } : {});
  const destinationStore = await createDestinationStore(store, now);
  const destinations = () => effectiveDestinations(config, env);
  const knownAddresses = () => [...new Set([...destinations().addresses, ...config.settings.notifications, ...config.hunts.flatMap((hunt) => hunt.extraNotifications)])];
  const baseFetch = options.fetch ?? globalThis.fetch;
  const devices = createDevices({ destinations: destinationStore, now, fetch: baseFetch });
  const knownDestinations = () => [...knownAddresses().map(addressDestination), ...devices.list()];
  const names = () => destinationNames(knownDestinations(), destinationStore.data().names);
  const nameOf = (id: string) => names().get(id) ?? id;
  const hasDestination = () => destinations().addresses.length > 0 || devices.list().length > 0;
  const canSend = () => dryRun || hasDestination();
  const secrets = () => [...knownAddresses().flatMap((address) => secretsOf(address, LOG_SECRET_LENGTH)), ...devices.secrets(), config.settings.wallet?.privateKey ?? ""];
  const logger = createLogger({
    secrets,
    now,
    ...(options.logSink ? { sink: options.logSink } : {}),
  });
  if (destinationStore.unreadableCopy !== null) logger.warn("destinations.json cannot be read: names and devices start again", { copy: destinationStore.unreadableCopy });
  const userAgent = `cinema-watch/${options.version} (+https://github.com/PilaScat/cinema-watch)`;
  const http = createHttpClient({
    allowedHosts: [hostOf(UCI_API_BASE), hostOf(WEBTIC_DIRECT_BASE), hostOf(SPACE_SITE), "api.github.com"],
    userAgent,
    now,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });
  const probeAbort = new AbortController();
  const probeHttp = createHttpClient({
    allowedHosts: [hostOf(WEBTIC_DIRECT_BASE)],
    userAgent,
    now,
    timeoutMs: VENUE_TIMEOUT_MS,
    backoffBaseMs: 0,
    backoffMaxMs: 0,
    retryDelayMs: 0,
    fetch: (input, init) => baseFetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, probeAbort.signal]) : probeAbort.signal }),
  });
  const clock = { now };
  const caches: LegacyCaches = {
    programming: createTtlCache<Showing[]>({ ttlMs: CACHE_TTL_MS, maxEntries: 500, clock }),
    schedule: createTtlCache<Map<IsoDay, Showing[]>>({ ttlMs: CACHE_TTL_MS, maxEntries: 100, clock }),
    occupancy: createTtlCache<Occupancy>({ ttlMs: CACHE_TTL_MS, maxEntries: 500, clock }),
    performance: createTtlCache<PerformanceInfo>({ ttlMs: PERFORMANCE_TTL_MS, maxEntries: 2000, clock }),
  };
  const uci = createUciClient(http);
  const hallStore = createFileHallStore(store);
  const direct = createWebticDirectClient(http);
  const directSeats = createSeatClient(direct.seats, { hallStore, now });
  const spaceClient = createSpaceClient({
    http,
    fetch: createGuardedFetch([hostOf(SPACE_SITE)], (input, init) => baseFetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, probeAbort.signal]) : probeAbort.signal })),
    userAgent,
    now,
  });
  const spaceFilms = createTtlCache<SpaceFilm[]>({ ttlMs: CATALOG_TTL_MS, clock });
  const t18Client = createT18Client({
    fetch: (url, init) => baseFetch(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, probeAbort.signal]) : probeAbort.signal }),
    pacer: createPacer({ intervalMs: T18_PAGE_INTERVAL_MS, cooldownMs: T18_COOLDOWN_MS, now, sleep: options.sleep ?? ((ms) => sleepUnlessClosed(ms, probeAbort.signal)) }),
    userAgent,
  });
  const dayProgramme = await createDayProgramme(store, now);
  const sources = [
    createUciCircuit({ uci, seats: directSeats, caches }),
    createWebticCircuit({
      roundScheduling: (localId) => roundSchedule(localId),
      scheduling: (localId) => direct.scheduling(localId),
      knows: (localId) => isDirectLocal(localId),
      seats: directSeats,
      caches,
    }),
    createSpaceCircuit({
      client: spaceClient,
      schedule: createTtlCache<Map<IsoDay, Showing[]>>({ ttlMs: CACHE_TTL_MS, maxEntries: 100, clock }),
      seats: createTtlCache<SpaceSeats>({ ttlMs: CACHE_TTL_MS, maxEntries: 500, clock }),
      describe: (key) => describeShowing(key),
      now,
    }),
    createT18Circuit({
      client: t18Client,
      hostOf: (theatreSlug) => t18HostOf(theatreSlug),
      homes: createTtlCache<T18Home>({ ttlMs: CACHE_TTL_MS, maxEntries: 100, clock }),
      theaters: createTtlCache<Map<string, string>>({ ttlMs: T18_THEATERS_TTL_MS, maxEntries: 200, clock }),
      hallStore,
      describe: (key) => describeT18(key),
      onHome: (theatreSlug, home) => refreshT18Movies(theatreSlug, home),
      now,
    }),
  ];
  const circuits = createCircuits(sources.map((circuit) => recording(circuit, dayProgramme, now)));
  const runnerDeps = { circuits };
  let dayReading = false;
  let dayRun: Promise<void> = Promise.resolve();
  let dayRetryAt = 0;
  let venueList: VenueList | null = await loadVenueList(store);
  let foundVenues: WebticVenue[] = [];
  const probeDirect = createWebticDirectClient(probeHttp);
  let probing = false;
  let probeRun: Promise<void> = Promise.resolve();
  let closed = false;
  let venueRetryAt = 0;
  let spaceVenues: SpaceVenueList | null = await loadSpaceVenues(store);
  let spaceRefreshing = false;
  let spaceRun: Promise<void> = Promise.resolve();
  let spaceRetryAt = 0;
  let t18Venues: T18VenueList | null = await loadT18Venues(store);
  let t18Refreshing = false;
  let t18Run: Promise<void> = Promise.resolve();
  let t18RetryAt = 0;
  const theatreList = createTtlCache<Theatre[]>({ ttlMs: PERFORMANCE_TTL_MS, clock });
  const fullProgramming = createTtlCache<Map<IsoDay, Showing[]>>({ ttlMs: PROGRAMMING_TTL_MS, maxEntries: 3, clock });
  const programmingReadAt = new Map<string, number>();
  const programmingReads = createTtlCache<ProgrammingRead>({ ttlMs: PROGRAMMING_TTL_MS, maxEntries: 3, clock });
  const catalog = createTtlCache<CatalogMovie[]>({ ttlMs: CATALOG_TTL_MS, clock });
  const history = createHistory(store);
  const eventLog = createEventLog(store);

  function exclusive<T>(job: () => Promise<T>): Promise<T> {
    const run = queue.then(job);
    queue = run.catch(() => undefined);
    return run;
  }

  async function persistState(): Promise<void> {
    if (!dryRun) await saveState(store, state);
  }

  function setHuntState(huntId: string, hunt: HuntState): void {
    state = { ...state, hunts: { ...state.hunts, [huntId]: hunt } };
  }

  async function reloadConfig(): Promise<void> {
    try {
      config = await loadConfig(store, { createIfMissing: false, upgradeFile: !dryRun });
      setMessageLocale(config.settings.language);
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      logger.error("config", { error: error.message });
    }
  }

  async function writeConfig(next: Config): Promise<void> {
    config = next;
    setMessageLocale(config.settings.language);
    await saveConfig(store, config);
  }

  function huntById(id: string): Hunt | null {
    if (!HUNT_ID.test(id)) return null;
    return config.hunts.find((hunt) => hunt.id === id) ?? null;
  }

  function currentVenues(): WebticVenue[] {
    return venueList?.venues ?? foundVenues;
  }

  function refreshVenueMovies(theatreSlug: string, programming: Map<IsoDay, Showing[]>): void {
    const refreshed = (venues: WebticVenue[]) => venues.map((venue) => (venue.theatre.slug === theatreSlug ? { ...venue, movies: moviesOf(programming) } : venue));
    if (venueList !== null) venueList = { ...venueList, venues: refreshed(venueList.venues) };
    foundVenues = refreshed(foundVenues);
  }

  async function roundSchedule(localId: number): Promise<Map<IsoDay, Showing[]>> {
    const programming = await direct.scheduling(localId);
    refreshVenueMovies(webticSlug(localId), programming);
    return programming;
  }

  function spaceTheatres(): Theatre[] {
    return spaceVenues?.theatres ?? [];
  }

  function t18Theatres(): Theatre[] {
    return (t18Venues?.venues ?? []).map((venue) => venue.theatre);
  }

  function t18HostOf(theatreSlug: string): string | null {
    const known = t18Venues?.venues.find((venue) => venue.theatre.slug === theatreSlug)?.host;
    return known ?? config.settings.t18Hosts.find((host) => t18Slug(host) === theatreSlug) ?? null;
  }

  function describeT18(key: string): { theatreSlug: string; startsAt: string; title: string; room: string; cartUrl: string } | null {
    const known = Object.values(state.hunts).flatMap((hunt) => Object.values(hunt.showings)).find((showing) => showing.key === key);
    return known ? { theatreSlug: known.theatreSlug, startsAt: known.startsAt, title: known.movieTitle, room: known.room, cartUrl: known.cartUrl } : null;
  }

  function refreshT18Movies(theatreSlug: string, home: T18Home): void {
    if (t18Venues === null) return;
    t18Venues = { ...t18Venues, venues: t18Venues.venues.map((venue) => (venue.theatre.slug === theatreSlug ? { ...venue, movies: moviesOfHome(home) } : venue)) };
  }

  async function theatres(): Promise<Theatre[]> {
    const list = await theatreList.getOrLoad("all", () => uci.theatres());
    return [...list, ...(venueList === null ? foundVenues.map((venue) => venue.theatre) : venueTheatres(venueList)), ...spaceTheatres(), ...t18Theatres()];
  }

  function describeShowing(key: string): { startsAt: string; title: string; cartUrl: string } | null {
    const known = Object.values(state.hunts).flatMap((hunt) => Object.values(hunt.showings)).find((showing) => showing.key === key);
    return known ? { startsAt: known.startsAt, title: known.movieTitle, cartUrl: known.cartUrl } : null;
  }

  async function spaceCatalog(): Promise<SpaceFilm[]> {
    return spaceFilms.getOrLoad("all", () => spaceClient.films()).catch((): SpaceFilm[] => []);
  }

  function isDirectLocal(localId: number): boolean {
    const slugs = [...currentVenues().map((venue) => venue.theatre.slug), ...config.hunts.flatMap((hunt) => hunt.theatres)];
    return slugs.some((slug) => localIdOfSlug(slug) === localId);
  }

  function chainOf(key: string, theatreSlug?: string): Chain {
    if (isSpaceKey(key)) return "space";
    if (isT18Key(key)) return "t18";
    const known = theatreSlug ?? Object.values(state.hunts).flatMap((hunt) => Object.values(hunt.showings)).find((showing) => showing.key === key)?.theatreSlug;
    const [localId] = parseLegacyKey(key);
    if (known !== undefined) return localIdOfSlug(known) === localId ? "webtic" : "uci";
    return isDirectLocal(localId) ? "webtic" : "uci";
  }

  function rereadDue(theatreSlug: string): boolean {
    const last = programmingReadAt.get(theatreSlug);
    return last === undefined || now() - last >= MANUAL_REFRESH_MS;
  }

  function markProgrammingRead(theatreSlug: string): void {
    for (const [slug, at] of programmingReadAt) if (now() - at >= MANUAL_REFRESH_MS) programmingReadAt.delete(slug);
    programmingReadAt.set(theatreSlug, now());
  }

  async function programmingOf(theatreSlug: string, options: { fresh?: boolean } = {}): Promise<Map<IsoDay, Showing[]>> {
    const fresh = options.fresh === true && rereadDue(theatreSlug);
    const load = async (): Promise<Map<IsoDay, Showing[]>> => {
      markProgrammingRead(theatreSlug);
      const programming = await circuits.forSlug(theatreSlug).programming(theatreSlug, fresh);
      programmingReads.set(theatreSlug, { readAt: now(), failed: false });
      return programming;
    };
    if (!fresh) return fullProgramming.getOrLoad(theatreSlug, load);
    const known = fullProgramming.get(theatreSlug);
    try {
      return await fullProgramming.getOrLoad(theatreSlug, load, { bypass: true });
    } catch (error) {
      if (known === undefined) throw error;
      programmingReads.set(theatreSlug, { readAt: programmingReads.get(theatreSlug)?.readAt ?? now(), failed: true });
      return known;
    }
  }

  async function movieTheatres(movieSlug: string): Promise<MovieTheatre[]> {
    const uciMovies = catalog.get("all");
    const inUci = uciMovies === undefined || uciMovies.some((movie) => movie.slug === movieSlug);
    const fromUci = inUci ? await uci.movieTheatres(movieSlug).catch((): MovieTheatre[] => []) : [];
    const names = new Map(spaceTheatres().map((theatre) => [theatre.slug, theatre.name]));
    const fromSpace = (await spaceCatalog())
      .filter((movie) => movie.slug === movieSlug)
      .flatMap((movie) => movie.cinemaIds.map((cinemaId) => spaceSlug(cinemaId)))
      .filter((slug) => names.has(slug))
      .map((slug): MovieTheatre => ({ slug, name: names.get(slug) ?? slug, variants: [] }));
    const fromT18 = (t18Venues?.venues ?? [])
      .filter((venue) => venue.movies.some((movie) => movie.slug === movieSlug))
      .map((venue): MovieTheatre => ({ slug: venue.theatre.slug, name: venue.theatre.name, variants: [] }));
    return [...fromUci, ...venuesWithMovie(currentVenues(), movieSlug), ...fromSpace, ...fromT18];
  }

  async function finishProbe(list: VenueList): Promise<void> {
    if (list.venues.length === 0) throw new Error("no Webtic venue with films");
    venueList = list;
    await saveVenueList(store, list);
    logger.info("webtic venues", { venues: list.venues.length });
  }

  function startVenueProbe(): void {
    if (closed || probing || dryRun || now() < venueRetryAt || !venuesDue(venueList, now())) return;
    probing = true;
    foundVenues = [];
    probeRun = probeVenues(probeDirect, now, { onFound: (venue) => foundVenues.push(venue), stopped: () => closed })
      .then(async (list) => {
        if (!closed) await finishProbe(list);
      })
      .catch((error: unknown) => {
        venueRetryAt = now() + VENUE_RETRY_MS;
        if (!closed) logger.warn("webtic venues", { error: errorText(error) });
      })
      .finally(() => {
        probing = false;
      });
  }

  function startSpaceRefresh(): void {
    if (closed || spaceRefreshing || dryRun || now() < spaceRetryAt || !spaceVenuesDue(spaceVenues, now())) return;
    spaceRefreshing = true;
    spaceRun = buildSpaceVenues(spaceClient, now)
      .then(async (list) => {
        if (closed) return;
        spaceVenues = list;
        await saveSpaceVenues(store, list);
        logger.info("space venues", { venues: list.theatres.length });
      })
      .catch((error: unknown) => {
        spaceRetryAt = now() + VENUE_RETRY_MS;
        if (!closed) logger.warn("space venues", { error: errorText(error) });
      })
      .finally(() => {
        spaceRefreshing = false;
      });
  }

  function t18Due(): boolean {
    const checked = new Set(t18Venues?.checkedHosts ?? []);
    return t18VenuesDue(t18Venues, now()) || config.settings.t18Hosts.some((host) => !checked.has(host));
  }

  function startT18Refresh(): void {
    if (closed || t18Refreshing || dryRun || now() < t18RetryAt || !t18Due()) return;
    t18Refreshing = true;
    const previous = t18Venues;
    const hosts = [...T18_SEED_HOSTS, ...config.settings.t18Hosts, ...(previous?.venues.map((venue) => venue.host) ?? [])];
    t18Run = buildT18Venues(t18Client, { hosts, previous, now, stopped: () => closed })
      .then(async (list) => {
        if (closed) return;
        t18Venues = list;
        await saveT18Venues(store, list);
        logger.info("t18 venues", { venues: list.venues.length });
      })
      .catch((error: unknown) => {
        t18RetryAt = now() + VENUE_RETRY_MS;
        if (!closed) logger.warn("t18 venues", { error: errorText(error) });
      })
      .finally(() => {
        t18Refreshing = false;
      });
  }

  async function saveDayProgramme(): Promise<void> {
    if (dryRun) return;
    try {
      await dayProgramme.save();
    } catch (error) {
      logger.warn("day programme", { error: errorText(error) });
    }
  }

  async function readDay(theatreSlugs: string[]): Promise<void> {
    for (const theatreSlug of theatreSlugs) {
      if (closed) return;
      try {
        await circuits.forSlug(theatreSlug).programming(theatreSlug, false);
      } catch (error) {
        dayRetryAt = now() + DAY_RETRY_MS;
        if (!closed) logger.warn("day programme", { theatre: theatreSlug, error: errorText(error) });
      }
    }
    await saveDayProgramme();
  }

  function startDayRead(): void {
    if (closed || dayReading || dryRun || now() < dayRetryAt) return;
    const unread = dayProgramme.unread([...config.settings.favouriteTheatres, ...config.hunts.filter(isActive).flatMap((hunt) => hunt.theatres)]);
    if (unread.length === 0) return;
    dayReading = true;
    dayRun = readDay(unread).finally(() => {
      dayReading = false;
    });
  }

  async function programmeOf(theatreSlug: string, options: { fresh?: boolean } = {}): Promise<Map<IsoDay, Showing[]>> {
    const programming = await programmingOf(theatreSlug, options);
    await saveDayProgramme();
    return dayProgramme.withStarted(theatreSlug, programming);
  }

  async function close(): Promise<void> {
    closed = true;
    probeAbort.abort();
    await probeRun;
    await spaceRun;
    await t18Run;
    await dayRun;
    await exclusive(() => Promise.resolve());
  }

  async function theatreNames(): Promise<Record<string, string>> {
    const fromUci = await theatreList.getOrLoad("all", () => uci.theatres()).catch((): Theatre[] => []);
    return Object.fromEntries([...fromUci, ...currentVenues().map((venue) => venue.theatre), ...spaceTheatres(), ...t18Theatres()].map((theatre) => [theatre.slug, theatre.name]));
  }

  async function hallView(key: string, huntId?: string, theatreSlug?: string): Promise<HallView> {
    const chain = chainOf(key, theatreSlug);
    const circuit = circuits.forChain(chain);
    const { performance, hall, occupancy } = await circuit.seats(key, false);
    const hunt = huntId === undefined ? null : huntById(huntId);
    const zone = hunt ? zoneFor(hunt, performance.hallKey) : config.settings.defaultZone;
    const rule = { zone, together: hunt?.together ?? DEFAULT_TOGETHER, sellableTypes: config.settings.sellableTypes };
    return { performance, chain, hall, occupancy, rule, tiers: performance.priceTiers ?? [], analysis: analyzeSeats(hall, occupancy, rule), cartUrl: (movieSlug) => circuit.cartUrl(key, performance, movieSlug) };
  }

  async function rememberOutcomes(outcomes: Outcome[]): Promise<void> {
    await saveNotReceiving(notReceivingAfter(state.notReceiving, outcomes, now()));
  }

  async function saveNotReceiving(notReceiving: State["notReceiving"]): Promise<void> {
    if (JSON.stringify(notReceiving) === JSON.stringify(state.notReceiving)) return;
    state = { ...state, notReceiving };
    try {
      await persistState();
    } catch (error) {
      logger.error("destinations", { error: errorText(error) });
    }
  }

  async function sendToAddresses(addresses: string[], message: AppriseMessage): Promise<Outcome[]> {
    const results = await apprise.deliver(addresses, message);
    return results.map(({ address, error, pictureError }) => ({ id: addressId(address), error, pictureError, isLost: false }));
  }

  async function outcomesOf(...sendings: Array<Promise<Outcome[]>>): Promise<Outcome[]> {
    const outcomes = (await Promise.all(sendings)).flat();
    await rememberOutcomes(outcomes);
    return outcomes;
  }

  async function send(message: RoundMessage, photos: Map<string, Uint8Array>, extra: string[] = []): Promise<Delivery> {
    if (options.outbox) {
      await options.outbox(message, photos);
      return SENT;
    }
    const primary = destinations().addresses;
    const pictures = message.photoKeys.flatMap((key) => photos.get(key) ?? []);
    const outcomes = await outcomesOf(
      sendToAddresses([...new Set([...primary, ...extra])], { text: message.text, telegramText: message.telegramText, pictures }),
      devices.send(message.note),
    );
    return deliveryOf(outcomes, [...primary.map(addressId), ...devices.list().map(({ id }) => id)], nameOf);
  }

  async function sendTexts(texts: string[], path: string): Promise<Delivery> {
    const deliveries: Delivery[] = [];
    for (const text of texts) deliveries.push(await send({ text, telegramText: text, photoKeys: [], note: noteOf(text, path) }, new Map()));
    return { delivered: deliveries.every((delivery) => delivery.delivered), errors: deliveries.flatMap((delivery) => delivery.errors), pictureErrors: [] };
  }

  async function notify(hunt: Hunt, events: HuntEvent[], observation: HuntObservation): Promise<Delivery> {
    if (events.length > 0 && !canSend()) return { ...SENT, delivered: false };
    const names = events.length === 0 ? {} : await theatreNames();
    const message = composeRound(events, { hunt, publicUrl: config.settings.publicUrl, albumSize: config.settings.albumSize, theatreNames: names });
    if (message === null) return SENT;
    return send(message, renderPhotos(message.photoKeys, observation, names), hunt.extraNotifications);
  }

  async function log(entries: EventEntry[]): Promise<void> {
    if (!dryRun) await eventLog.add(entries);
  }

  async function recordRound(hunt: Hunt, observation: HuntObservation, events: HuntEvent[], at: number, delivery: Delivery): Promise<void> {
    if (dryRun) return;
    const historyDays = { ...state.historyDays };
    for (const { showing, analysis } of observation.round.showings) {
      if (!analysis) continue;
      await history.append(showing.key, { t: at, free: analysis.free, freeGood: analysis.freeInZone });
      historyDays[showing.key] = showing.day;
    }
    state = { ...state, historyDays };
    const newSeatTypes = observation.unknownSeatTypes.filter((type) => !knownUnknownTypes.has(type));
    newSeatTypes.forEach((type) => knownUnknownTypes.add(type));
    await log(roundEntries({ hunt, observation, events, at, deliveryErrors: [...delivery.errors, ...delivery.pictureErrors], newSeatTypes, secrets: secrets() }));
  }

  async function recordRoundSafely(hunt: Hunt, observation: HuntObservation, events: HuntEvent[], at: number, delivery: Delivery): Promise<string | null> {
    try {
      await recordRound(hunt, observation, events, at, delivery);
      return null;
    } catch (error) {
      const message = errorText(error);
      logger.error("round record", { hunt: hunt.id, error: redact(message, secrets()) });
      return message;
    }
  }

  async function warnOnErrors(hunt: Hunt, previous: HuntState, errors: string[], at: number): Promise<string | null> {
    if (!errorWarningDue(previous, errors, at, canSend())) return previous.errorNotifiedDay;
    logger.warn("hunt errors", { hunt: hunt.id, errors });
    const detail = errors.length > 1 ? `${errors[0] ?? ""} (+${errors.length - 1})` : (errors[0] ?? "");
    const text = copy.errors.huntFailed(escapeHtml(hunt.name), escapeHtml(redact(detail, secrets())));
    const result = await sendTexts([text], `/hunts/${hunt.id}`);
    return result.delivered ? romeToday(new Date(at)) : previous.errorNotifiedDay;
  }

  async function failRound(hunt: Hunt, previous: HuntState, at: number, error: unknown): Promise<RunReport> {
    const message = redact(errorText(error), secrets());
    logger.error("round", { hunt: hunt.id, error: message });
    setHuntState(hunt.id, {
      ...previous,
      errorSince: errorSinceOf(previous, true, at),
      nextRunAt: nextRunAt(hunt, config.settings, at, random()),
      lastRun: { at, ok: false, error: message, showings: 0 },
    });
    await persistState();
    try {
      await log([{ t: at, huntId: hunt.id, kind: "error", key: null, detail: message }]);
    } catch (logError) {
      logger.error("event log", { error: errorText(logError) });
    }
    return { huntId: hunt.id, events: 0, error: message, skipped: false };
  }

  async function runHunt(hunt: Hunt, fresh: boolean): Promise<RunReport> {
    const at = now();
    const previous = huntStateOf(state, hunt.id);
    let reached = previous;
    try {
      const observation = await observeHunt(runnerDeps, hunt, config.settings, new Date(at), { fresh });
      const { state: next, events } = diffRound(previous, observation.round, hunt);
      const allowed = isMuted(previous, at) ? [] : events.filter((event) => eventAllowed(event, hunt));
      const delivery = await notify(hunt, allowed, observation);
      if (delivery.delivered) reached = next;
      const recordError = await recordRoundSafely(hunt, observation, events, at, delivery);
      const errorSince = errorSinceOf(previous, observation.errors.length > 0, at);
      const errorNotifiedDay = await warnOnErrors(hunt, { ...previous, errorSince }, observation.errors, at);
      const base = delivery.delivered ? next : previous;
      const firstError = observation.errors[0] ?? delivery.errors[0] ?? recordError ?? undefined;
      const lastError = firstError === undefined ? null : redact(firstError, secrets());
      setHuntState(hunt.id, {
        ...base,
        errorNotifiedDay,
        errorSince,
        hallsToReconfirm: hallsToReconfirm(hunt, previous, observation),
        nextRunAt: nextRunAt(hunt, config.settings, at, random()),
        lastRun: { at, ok: lastError === null, error: lastError, showings: observation.round.showings.length },
      });
      await persistState();
      return { huntId: hunt.id, events: delivery.delivered ? allowed.length : 0, error: lastError, skipped: false };
    } catch (error) {
      return failRound(hunt, reached, at, error);
    }
  }

  async function archive(huntIds: string[]): Promise<void> {
    if (huntIds.length === 0) return;
    const archivedAt = new Date(now()).toISOString();
    await writeConfig({
      ...config,
      hunts: config.hunts.map((hunt) => (huntIds.includes(hunt.id) && hunt.archivedAt === null ? { ...hunt, archivedAt } : hunt)),
    });
  }

  async function prune(): Promise<void> {
    const at = now();
    for (const key of expiredHistoryKeys(state, at)) await history.remove(key);
    const known = new Set(knownDestinations().map(({ id }) => id));
    const notReceiving = Object.fromEntries(Object.entries(state.notReceiving).filter(([id]) => known.has(id)));
    const next = { ...prunedState(state, config, at), notReceiving };
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    await persistState();
  }

  async function editDestinations(edits: DestinationEdits, seen = names()): Promise<void> {
    if (dryRun) return;
    await devices.remove(edits.removed);
    await destinationStore.save({ names: renamedDestinations(knownDestinations(), destinationStore.data().names, edits, seen) });
  }

  async function maintain(): Promise<void> {
    try {
      await archive(finishedHuntIds(config, now()));
      await prune();
      await editDestinations(NO_EDITS);
      await tickets.prune();
    } catch (error) {
      logger.error("maintenance", { error: redact(errorText(error), secrets()) });
    }
  }

  const lookupDurations = createDurationLookup({
    theatres,
    programming: (theatreSlug) =>
      programmingOf(theatreSlug).catch((error: unknown) => {
        logger.warn("ticket length", { theatre: theatreSlug, error: errorText(error) });
        return new Map<IsoDay, Showing[]>();
      }),
    now,
  });

  async function fillTicketDurations(): Promise<void> {
    if (dryRun) return;
    try {
      const found = await lookupDurations(await tickets.list());
      if (found.size > 0) await tickets.setDurations(found);
    } catch (error) {
      logger.warn("ticket length", { error: redact(errorText(error), secrets()) });
    }
  }

  async function checkVersion(): Promise<void> {
    if (!versionCheckDue(state, now())) return;
    let latestVersion = state.latestVersion;
    try {
      const tag = releaseTag(await http.getJson(RELEASES_URL, { headers: { Accept: "application/vnd.github+json" } }));
      if (tag === null) logger.warn("version check", { error: "release without tag" });
      latestVersion = tag ?? latestVersion;
    } catch (error) {
      logger.warn("version check", { error: errorText(error) });
    }
    state = { ...state, lastVersionCheckAt: now(), latestVersion };
    await persistState();
  }

  async function sendDigestIfDue(): Promise<void> {
    const at = now();
    if (!digestDue(config, state, at, canSend())) return;
    const day = romeNow(new Date(at)).day;
    const delivery = await sendTexts(composeDigest(digestEntries(config, state, true)), "/");
    if (!delivery.delivered) {
      logger.warn("digest", { errors: delivery.errors });
      return;
    }
    state = { ...state, lastDigestDate: day };
    await persistState();
  }

  async function tickNow(): Promise<void> {
    await reloadConfig();
    await maintain();
    if (isQuiet(config.settings, now())) return;
    startVenueProbe();
    startSpaceRefresh();
    startT18Refresh();
    await checkVersion();
    for (const hunt of config.hunts) {
      if (closed) return;
      if (isDue(hunt, state, now())) await runHunt(hunt, false);
    }
    await saveDayProgramme();
    startDayRead();
    await fillTicketDurations();
    await sendDigestIfDue();
  }

  async function runNowLocked(huntId?: string): Promise<RunReport[]> {
    await reloadConfig();
    const targets = config.hunts.filter((hunt) => isActive(hunt) && (huntId === undefined || hunt.id === huntId));
    const reports: RunReport[] = [];
    for (const hunt of targets) {
      if (closed) break;
      if (refreshedRecently(huntStateOf(state, hunt.id), now())) {
        reports.push({ huntId: hunt.id, events: 0, error: null, skipped: true });
        continue;
      }
      const report = await runHunt(hunt, true);
      setHuntState(hunt.id, { ...huntStateOf(state, hunt.id), manualRunAt: now() });
      await persistState();
      reports.push(report);
    }
    return reports;
  }

  function addressPlaces(source: Config): Array<{ path: string; address: string }> {
    const placesIn = (prefix: string, addresses: string[]) => addresses.map((address, index) => ({ path: `${prefix}[${index}]`, address }));
    return [...placesIn("settings.notifications", source.settings.notifications), ...source.hunts.flatMap((hunt, index) => placesIn(`hunts[${index}].extraNotifications`, hunt.extraNotifications))];
  }

  async function addressIssues(next: Config): Promise<ConfigIssue[]> {
    const known = new Set(addressPlaces(config).map((place) => place.address));
    const added = addressPlaces(next).filter((place) => !known.has(place.address));
    const addresses = [...new Set(added.map((place) => place.address))];
    const checks = await apprise.check(addresses);
    const problems = new Map(addresses.map((address, index) => [address, checks[index]]));
    return added.flatMap(({ path, address }) => {
      const check = problems.get(address);
      return check === "valid" ? [] : [{ path, message: check === "unknown" ? "addressUnknown" : "addressUnchecked" }];
    });
  }

  async function writeChecked(result: ParseResult, edits: DestinationEdits = NO_EDITS): Promise<ParseResult> {
    if (!result.ok) return result;
    const issues = await addressIssues(result.config);
    if (issues.length > 0) return { ok: false, issues };
    const seen = names();
    await writeConfig(result.config);
    await editDestinations(edits, seen);
    return result;
  }

  async function saveValidated(next: unknown, edits?: DestinationEdits): Promise<ParseResult> {
    return writeChecked(parseConfig(next), edits);
  }

  async function importLocked(text: string): Promise<ParseResult> {
    return writeChecked(importConfig(config, text));
  }

  const manualSendAt = new Map<string, number>();

  function sentRecently(what: string): boolean {
    const last = manualSendAt.get(what);
    if (last !== undefined && now() - last < MANUAL_REFRESH_MS) return true;
    manualSendAt.set(what, now());
    return false;
  }

  async function sendTicketLocked(card: Uint8Array, caption: string): Promise<SendOutcome> {
    const { addresses } = destinations();
    if (addresses.length === 0) return { ok: false, problems: [copy.errors.noDestination] };
    const outcomes = await outcomesOf(sendToAddresses(addresses, { text: caption, pictures: [card] }));
    const problems = failuresOf(outcomes, nameOf, (outcome) => outcome.error ?? outcome.pictureError);
    return { ok: problems.length < outcomes.length, problems };
  }

  function sendTestTo(destination: DestinationView): Promise<Outcome[]> {
    const { test, links } = copy.messages;
    if (destination.isDevice) return devices.send({ title: plainText(test.header), body: test.body, path: "/" }, [destination.id]);
    const { publicUrl } = config.settings;
    const textWith = (write: typeof plainLink): string =>
      [test.header, test.body, ...(publicUrl === null ? [] : ["", write({ label: links.openApp, url: publicUrl })])].join("\n");
    const addresses = knownAddresses().filter((address) => addressId(address) === destination.id);
    return sendToAddresses(addresses, { text: textWith(plainLink), telegramText: textWith(telegramLink), pictures: [] });
  }

  async function sendTestLocked(destinationId: string): Promise<SendOutcome> {
    const destination = viewsOf(knownDestinations(), names(), state.notReceiving).find(({ id }) => id === destinationId);
    if (destination === undefined) return { ok: false, problems: [copy.errors.noDestination] };
    if (sentRecently(`test ${destinationId}`)) return { ok: false, problems: [copy.errors.sentTooSoon] };
    const problems = failuresOf(await outcomesOf(sendTestTo(destination)), nameOf, (outcome) => outcome.error);
    return { ok: problems.length === 0, problems };
  }

  async function addDeviceLocked(device: NewDevice): Promise<void> {
    const shown = names();
    const id = await devices.add(device, (other) => shown.get(other) === device.name && state.notReceiving[other]?.isLost === true);
    await editDestinations({ ...NO_EDITS, names: { [id]: device.name } });
    await forgetProblem(id);
  }

  async function renewDeviceLocked(endpoint: string, subscription: Subscription): Promise<boolean> {
    const id = await devices.renew(endpoint, subscription);
    if (id !== null) await forgetProblem(id);
    return id !== null;
  }

  async function forgetProblem(id: string): Promise<void> {
    await saveNotReceiving(Object.fromEntries(Object.entries(state.notReceiving).filter(([other]) => other !== id)));
  }

  function deviceState(endpoint: string): { state: DeviceState; id: string | null } {
    const device = devices.at(endpoint);
    if (device === null) return { state: "unknown", id: null };
    return { state: state.notReceiving[device.id]?.isLost === true ? "lost" : "listening", id: device.id };
  }

  async function sendSnapshotLocked(huntId: string): Promise<boolean> {
    const hunt = huntById(huntId);
    if (!hunt || sentRecently(hunt.id)) return false;
    const observation = await observeHunt(runnerDeps, hunt, config.settings, new Date(now()), { fresh: true });
    const events: HuntEvent[] = observation.round.showings.map((observed) => ({ kind: "newShowing", showing: snapshotOf(observed) }));
    return (await notify(hunt, events, observation)).delivered && events.length > 0;
  }

  async function confirmHallZoneLocked(huntId: string, hallKey: string): Promise<void> {
    const huntState = huntStateOf(state, huntId);
    if (!huntState.hallsToReconfirm.includes(hallKey)) return;
    setHuntState(huntId, { ...huntState, hallsToReconfirm: huntState.hallsToReconfirm.filter((key) => key !== hallKey) });
    await persistState();
  }

  async function confirmMovieLocked(huntId: string, slug: string): Promise<void> {
    await writeConfig({
      ...config,
      hunts: config.hunts.map((hunt) =>
        hunt.id === huntId && hunt.movie.kind === "title" && !hunt.movie.confirmedSlugs.includes(slug)
          ? { ...hunt, movie: { ...hunt.movie, confirmedSlugs: [...hunt.movie.confirmedSlugs, slug] } }
          : hunt,
      ),
    });
    const huntState = huntStateOf(state, huntId);
    setHuntState(huntId, { ...huntState, pendingMovieSlugs: huntState.pendingMovieSlugs.filter((pending) => pending !== slug) });
    await persistState();
  }

  async function restoreLocked(huntId: string): Promise<void> {
    await writeConfig({ ...config, hunts: config.hunts.map((hunt) => (hunt.id === huntId ? { ...hunt, archivedAt: null } : hunt)) });
  }

  async function setEnabled(huntId: string, enabled: boolean): Promise<void> {
    await writeConfig({ ...config, hunts: config.hunts.map((hunt) => (hunt.id === huntId ? { ...hunt, enabled } : hunt)) });
  }

  async function resumeLocked(huntId: string): Promise<void> {
    if (huntById(huntId)?.enabled === false) await setEnabled(huntId, true);
    await setMute(huntId, null);
  }

  async function setFavouriteLocked(theatreSlug: string, favourite: boolean): Promise<void> {
    const others = config.settings.favouriteTheatres.filter((slug) => slug !== theatreSlug);
    await writeConfig({ ...config, settings: { ...config.settings, favouriteTheatres: favourite ? [...others, theatreSlug] : others } });
  }

  async function setMute(huntId: string, mutedUntil: number | null): Promise<void> {
    setHuntState(huntId, { ...huntStateOf(state, huntId), mutedUntil });
    await persistState();
  }

  return {
    tick: () => exclusive(tickNow),
    saveConfig: (next, edits) => exclusive(() => saveValidated(typeof next === "function" ? next(config) : next, edits)),
    importConfig: (text: string) => exclusive(() => importLocked(text)),
    exportConfig: (include) => exportConfig(config, include),
    tickets,
    sendTest: (destinationId: string) => exclusive(() => sendTestLocked(destinationId)),
    sendTicket: (card: Uint8Array, caption: string) => exclusive(() => sendTicketLocked(card, caption)),
    sendSnapshot: (huntId: string) => exclusive(() => sendSnapshotLocked(huntId)),
    services: {
      theatres,
      programming: programmeOf,
      markOpened: (theatreSlug: string) => dayProgramme.markOpened(theatreSlug),
      programmingRead: (theatreSlug: string) => programmingReads.get(theatreSlug) ?? null,
      movieTheatres,
      movies: async () => mergeCatalogs(await catalog.getOrLoad("all", () => uci.catalog()), [...currentVenues().flatMap((venue) => venue.movies), ...(await spaceCatalog()), ...(t18Venues?.venues ?? []).flatMap((venue) => venue.movies)]),
      hall: hallView,
      venueStatus: () => ({ checkedAt: venueList?.checkedAt ?? null, probing, venues: currentVenues().length }),
    },
    runNow: (huntId?: string) => exclusive(() => runNowLocked(huntId)),
    mute: (huntId: string, durationMs: number) => exclusive(() => setMute(huntId, now() + durationMs)),
    pause: (huntId: string) => exclusive(() => setEnabled(huntId, false)),
    resume: (huntId: string) => exclusive(() => resumeLocked(huntId)),
    markBought: (huntId: string) => exclusive(() => archive([huntId])),
    restore: (huntId: string) => exclusive(() => restoreLocked(huntId)),
    setFavourite: (theatreSlug: string, favourite: boolean) => exclusive(() => setFavouriteLocked(theatreSlug, favourite)),
    confirmMovie: (huntId: string, slug: string) => exclusive(() => confirmMovieLocked(huntId, slug)),
    confirmHallZone: (huntId: string, hallKey: string) => exclusive(() => confirmHallZoneLocked(huntId, hallKey)),
    close,
    summaries: (huntIds?: string[]) => digestEntries(config, state, false).filter((entry) => huntIds === undefined || huntIds.includes(entry.hunt.id)),
    destinations,
    destinationViews: (addresses: string[]) => viewsOf(addresses.map(addressDestination), names(), state.notReceiving),
    hasDestination,
    devices: {
      views: () => viewsOf(devices.list(), names(), state.notReceiving),
      key: () => devices.key(),
      state: deviceState,
      add: (device: NewDevice) => exclusive(() => addDeviceLocked(device)),
      renew: (endpoint: string, subscription: Subscription) => exclusive(() => renewDeviceLocked(endpoint, subscription)),
    },
    huntById,
    history: (key: string) => history.read(key),
    events: (limit?: number) => eventLog.list(limit),
    config: () => config,
    state: () => state,
    logger,
  };
}
