import type { Context, Hono } from "hono";
import { formatGroup } from "../../format.js";
import { renderHallSvg } from "../../hall-svg.js";
import type { HistoryPoint } from "../../history.js";
import type { HallView, VenueStatus } from "../../watcher.js";
import type { CatalogMovie, IsoDay, Showing, Theatre } from "../../types.js";
import type { Settings } from "../../model.js";
import { chainOfSlug } from "../../circuits/index.js";
import { hasStarted } from "../../day-programme.js";
import { byDistance } from "../../distance.js";
import { localIdOfSlug } from "../../webtic-direct.js";
import { normalizeTitle } from "../../uci.js";
import { searchMovies } from "../../movie-search.js";
import { groupCatalog, groupOfSlug, type MovieGroup, type MovieVariant } from "../../movie-groups.js";
import { pageContext, renderPage, type AppDeps, type AppEnv } from "../app.js";
import { ActionForm, Badge, Button, buttonClass, Card, Chips, Empty, Field, FilterForm, inputClass, LinkButton, Notice, PageHeader, Stat, TextLink } from "../components.js";
import { DayTabs, HallPair, HallPreview, MovieCard, ShowingFilters, ShowingRow, TheatreGroup, TrendSection, type TheatreListing } from "../parts/browse.js";
import { withDuration } from "../parts/duration.js";
import { filterChoices, matching } from "../parts/filters.js";
import { backHref, fromOf, hereOf, queryString, withFrom, withQuery, type PageQuery } from "../parts/navigation.js";
import { fullPrices, lowestPrice, reducedPrices } from "../parts/prices.js";
import { movieTitleFor } from "../parts/titles.js";
import { ISO_DAY, SHOWING_KEY, SLUG } from "../../keys.js";
import { copy, formatDay, formatKm, formatTier, formatTime, localized } from "../i18n.js";

const NUMERIC = /^\d+$/;
const MAX_SHOWINGS = 12;
const MAX_QUERY = 100;

function isPrefetch(c: Context<AppEnv>): boolean {
  return [c.req.header("sec-purpose"), c.req.header("purpose")].some((value) => value !== undefined && value.toLowerCase().includes("prefetch"));
}

function validDay(value: string): boolean {
  return ISO_DAY.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

async function loadTheatres(deps: AppDeps): Promise<Theatre[] | null> {
  try {
    return await deps.watcher.services.theatres();
  } catch {
    return null;
  }
}

async function loadProgramming(deps: AppDeps, slug: string, fresh = false): Promise<Map<IsoDay, Showing[]> | null> {
  try {
    return await deps.watcher.services.programming(slug, { fresh });
  } catch {
    return null;
  }
}

async function hallOf(deps: AppDeps, key: string, huntId?: string, theatreSlug?: string): Promise<HallView | null> {
  try {
    return await deps.watcher.services.hall(key, huntId, theatreSlug);
  } catch {
    return null;
  }
}

async function loadHistory(deps: AppDeps, key: string): Promise<HistoryPoint[]> {
  try {
    return await deps.watcher.history(key);
  } catch {
    return [];
  }
}

function byName(theatres: Theatre[]): Theatre[] {
  return [...theatres].sort((a, b) => a.name.localeCompare(b.name, "it"));
}

function groupByRegion(theatres: Theatre[]): Array<[string, Theatre[]]> {
  const groups = new Map<string, Theatre[]>();
  for (const theatre of theatres) {
    const region = theatre.region ?? copy.ui.theatres.otherRegion;
    groups.set(region, [...(groups.get(region) ?? []), theatre]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "it"))
    .map(([region, items]) => [region, byName(items)]);
}

function programmeGroups(programming: Map<IsoDay, Showing[]>): MovieGroup[] {
  const movies = new Map<string, CatalogMovie>();
  for (const [day, showings] of [...programming.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    for (const showing of showings) {
      const known = movies.get(showing.movie.slug);
      if (known) {
        known.lastDay = day;
        if (!known.formats.includes(showing.formatGroup)) known.formats.push(showing.formatGroup);
      } else {
        movies.set(showing.movie.slug, { ...showing.movie, firstDay: day, lastDay: day, formats: [showing.formatGroup] });
      }
    }
  }
  return groupCatalog([...movies.values()]);
}

function movieShowings(programming: Map<IsoDay, Showing[]>, movies: Set<string>): Array<[IsoDay, Showing[]]> {
  return [...programming.entries()]
    .map(([day, showings]): [IsoDay, Showing[]] => [day, showings.filter((showing) => movies.has(showing.movie.slug))])
    .filter(([, showings]) => showings.length > 0)
    .sort(([a], [b]) => a.localeCompare(b));
}

function theatresQuery(query: string, showAll: boolean): PageQuery {
  return { q: query === "" ? undefined : query, all: showAll ? "1" : undefined };
}

function TheatreList(props: { theatres: Theatre[]; settings: Settings; showAll: boolean; query: string }) {
  const ui = copy.ui.theatres;
  const { home, radiusKm, favouriteTheatres } = props.settings;
  const listing: TheatreListing = { keep: theatresQuery(props.query, props.showAll) };
  const favourites = props.theatres.filter((theatre) => favouriteTheatres.includes(theatre.slug));
  const others = props.theatres.filter((theatre) => !favouriteTheatres.includes(theatre.slug));
  if (home === null) {
    return (
      <>
        {favourites.length > 0 ? <TheatreGroup {...listing} region={ui.favouritesTitle} theatres={byName(favourites)} favourite /> : null}
        {groupByRegion(others).map(([region, items]) => (
          <TheatreGroup {...listing} region={region} theatres={items} />
        ))}
      </>
    );
  }
  const starred = byDistance(favourites, home, null).near;
  const { near, far } = byDistance(others, home, radiusKm);
  const measured: TheatreListing = { ...listing, distances: new Map([...starred, ...near, ...far].map((item) => [item.theatre.slug, item.km])) };
  return (
    <>
      {starred.length > 0 ? <TheatreGroup {...measured} region={ui.favouritesTitle} theatres={starred.map((item) => item.theatre)} favourite /> : null}
      {near.length > 0 ? <TheatreGroup {...measured} region={ui.nearTitle(radiusKm)} theatres={near.map((item) => item.theatre)} /> : null}
      {far.length > 0 && props.showAll ? <TheatreGroup {...measured} region={ui.farTitle} theatres={far.map((item) => item.theatre)} /> : null}
      {far.length > 0 && !props.showAll ? (
        <TextLink href={withQuery("/theatres", theatresQuery(props.query, true))}>
          {ui.showFar(far.length)}
        </TextLink>
      ) : null}
    </>
  );
}

function TheatresPage(props: { theatres: Theatre[] | null; query: string; settings: Settings; showAll: boolean; venues: VenueStatus }) {
  const ui = copy.ui.theatres;
  const needle = normalizeTitle(props.query);
  const shown = (props.theatres ?? []).filter((theatre) => needle === "" || normalizeTitle(`${theatre.name} ${theatre.city}`).includes(needle));
  return (
    <>
      <PageHeader
        title={ui.title}
        description={props.settings.home === null ? ui.description : ui.descriptionNear}
        actions={<LinkButton href="/search" label={copy.ui.search.title} icon="search" variant="outline" />}
      />
      <FilterForm action="/theatres">
        <div class="w-full max-w-sm">
          <Field label={ui.filterLabel} for="q">
            <input id="q" name="q" type="search" value={props.query} placeholder={ui.filterPlaceholder} maxlength={MAX_QUERY} class={inputClass} />
          </Field>
        </div>
        <button type="submit" class={buttonClass("secondary")}>
          {ui.filterButton}
        </button>
      </FilterForm>
      {props.theatres === null ? <Notice tone="danger">{ui.loadError}</Notice> : null}
      {props.venues.checkedAt === null && props.venues.probing ? <Notice>{ui.venuesLoading(props.venues.venues)}</Notice> : null}
      {shown.length === 0 ? (
        <Empty text={ui.empty} />
      ) : (
        <TheatreList theatres={shown} settings={props.settings} showAll={props.showAll} query={props.query} />
      )}
    </>
  );
}

async function loadCatalog(deps: AppDeps): Promise<CatalogMovie[] | null> {
  try {
    return await deps.watcher.services.movies();
  } catch {
    return null;
  }
}

async function nearestFirst(deps: AppDeps, items: Array<{ slug: string; name: string }>): Promise<Array<{ slug: string; name: string; km: number | null; far: boolean }>> {
  const settings = deps.watcher.config().settings;
  if (settings.home === null) return items.map((item) => ({ ...item, km: null, far: false }));
  const known = new Map((await loadTheatres(deps) ?? []).map((theatre) => [theatre.slug, theatre]));
  const theatres = items.map((item): Theatre => known.get(item.slug) ?? { slug: item.slug, name: item.name, city: "", province: null, region: null, isLuxe: false, screens: [], lat: null, lon: null, chain: localIdOfSlug(item.slug) === null ? "uci" : "webtic" });
  const { near, far } = byDistance(theatres, settings.home, settings.radiusKm);
  const names = new Map(items.map((item) => [item.slug, item.name]));
  const shape = (isFar: boolean) => (entry: { theatre: Theatre; km: number | null }) => ({ slug: entry.theatre.slug, name: names.get(entry.theatre.slug) ?? entry.theatre.name, km: entry.km, far: isFar });
  return [...near.map(shape(false)), ...far.map(shape(true))];
}

async function loadMovieTheatres(deps: AppDeps, movie: string): Promise<Array<{ slug: string; name: string }>> {
  try {
    return (await deps.watcher.services.movieTheatres(movie)).map((item) => ({ slug: item.slug, name: item.name }));
  } catch {
    return [];
  }
}

interface GroupTheatres {
  theatres: Array<{ slug: string; name: string }>;
  versions: Map<string, MovieVariant[]>;
}

async function loadGroupTheatres(deps: AppDeps, variants: MovieVariant[]): Promise<GroupTheatres> {
  const lists = await Promise.all(variants.map((variant) => loadMovieTheatres(deps, variant.slug)));
  const names = new Map<string, string>();
  const versions = new Map<string, MovieVariant[]>();
  lists.forEach((list, index) => {
    for (const theatre of list) {
      names.set(theatre.slug, theatre.name);
      const known = versions.get(theatre.slug) ?? [];
      const variant = variants[index];
      if (variant && !known.some((item) => item.slug === variant.slug)) versions.set(theatre.slug, [...known, variant]);
    }
  });
  const theatres = [...names.entries()].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name, "it"));
  return { theatres, versions };
}

function groupsOfResults(groups: MovieGroup[], results: CatalogMovie[]): MovieGroup[] {
  const bySlug = new Map(groups.flatMap((group) => group.variants.map((variant) => [variant.slug, group] as const)));
  return [...new Set(results.flatMap((movie) => bySlug.get(movie.slug) ?? []))];
}

export function registerBrowseRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  const theatresUi = localized((all) => all.ui.theatres);
  const searchUi = localized((all) => all.ui.search);

  const listQuery = (c: Context<AppEnv>): string => (c.req.query("q") ?? "").trim().slice(0, MAX_QUERY);
  const showsAll = (c: Context<AppEnv>): boolean => c.req.query("all") === "1";

  app.get("/theatres", async (c) => {
    const theatres = await loadTheatres(deps);
    const settings = deps.watcher.config().settings;
    return renderPage(c, deps, { title: theatresUi.title, section: "theatres", body: <TheatresPage theatres={theatres} query={listQuery(c)} settings={settings} showAll={showsAll(c)} venues={deps.watcher.services.venueStatus()} /> });
  });

  app.get("/theatres/:slug", async (c) => {
    const slug = c.req.param("slug");
    if (!SLUG.test(slug)) return c.notFound();
    const theatres = await loadTheatres(deps);
    const theatre = theatres?.find((item) => item.slug === slug);
    if (theatres !== null && !theatre) return c.notFound();
    if (theatre && !isPrefetch(c)) deps.watcher.services.markOpened(slug);
    const programming = await loadProgramming(deps, slug, !isPrefetch(c));
    const programme = programming ?? new Map<IsoDay, Showing[]>();
    const choices = filterChoices(c, [...programme.values()].flat());
    const movies = programmeGroups(programme)
      .map((group) => ({ group, days: matching(movieShowings(programme, new Set(group.variants.map((variant) => variant.slug))), choices.selected) }))
      .filter(({ days }) => days.length > 0);
    const name = theatre?.name ?? slug;
    const read = programming === null ? null : deps.watcher.services.programmingRead(slug);
    return renderPage(c, deps, {
      title: name,
      section: "theatres",
      body: (
        <>
          <PageHeader
            title={name}
            description={read === null || read.failed ? theatresUi.programmingDescription : `${theatresUi.programmingDescription} ${theatresUi.refreshedAt(formatTime(read.readAt))}`}
            back={{ href: "/theatres", label: copy.ui.common.actions.back }}
            actions={
              <ActionForm action={withQuery(`/theatres/${slug}/refresh`, choices.selected)}>
                <Button label={copy.ui.common.actions.refresh} icon="refreshCw" variant="outline" />
              </ActionForm>
            }
          />
          {programming === null ? <Notice tone="danger">{theatresUi.programmingError}</Notice> : null}
          {read?.failed ? <Notice>{theatresUi.refreshFailed(formatTime(read.readAt))}</Notice> : null}
          <ShowingFilters choices={choices} keep={{}} />
          {movies.length === 0 ? (
            <Empty text={theatresUi.emptyMovies} />
          ) : (
            <div class="grid gap-3 md:grid-cols-2">
              {movies.map(({ group, days }) => (
                <MovieCard
                  href={withQuery(`/theatres/${slug}/movies/${group.slug}`, choices.selected)}
                  title={group.title}
                  poster={group.poster}
                  formats={group.formats}
                  detail={[theatresUi.days(days.length), theatresUi.firstDay(formatDay(days[0]?.[0] ?? ""))].join(" · ")}
                />
              ))}
            </div>
          )}
        </>
      ),
    });
  });

  app.post("/theatres/:slug/favourite", async (c) => {
    const slug = c.req.param("slug");
    if (!(await loadTheatres(deps))?.some((theatre) => theatre.slug === slug)) return c.notFound();
    await deps.watcher.setFavourite(slug, true);
    return c.redirect(withQuery("/theatres", theatresQuery(listQuery(c), showsAll(c))), 303);
  });

  app.post("/theatres/:slug/unfavourite", async (c) => {
    await deps.watcher.setFavourite(c.req.param("slug"), false);
    return c.redirect(withQuery("/theatres", theatresQuery(listQuery(c), showsAll(c))), 303);
  });

  app.post("/theatres/:slug/refresh", async (c) => {
    const slug = c.req.param("slug");
    if (!SLUG.test(slug)) return c.notFound();
    const programming = await loadProgramming(deps, slug, true);
    return c.redirect(withQuery(`/theatres/${slug}`, filterChoices(c, [...(programming?.values() ?? [])].flat()).selected), 303);
  });

  app.get("/theatres/:slug/movies/:movie", async (c) => {
    const slug = c.req.param("slug");
    const movie = c.req.param("movie");
    const dayParam = c.req.query("day");
    if (!SLUG.test(slug) || !SLUG.test(movie) || (dayParam !== undefined && !validDay(dayParam))) return c.notFound();
    const theatres = await loadTheatres(deps);
    const theatre = theatres?.find((item) => item.slug === slug);
    if (theatres !== null && !theatre) return c.notFound();
    if (theatre && !isPrefetch(c)) deps.watcher.services.markOpened(slug);
    const programming = await loadProgramming(deps, slug);
    const group = programming ? groupOfSlug(programmeGroups(programming), movie) : null;
    const versions = new Set(group?.variants.map((variant) => variant.slug) ?? [movie]);
    const all = programming ? movieShowings(programming, versions) : [];
    const choices = filterChoices(c, all.flatMap(([, showings]) => showings));
    const days = matching(all, choices.selected);
    const selected = days.find(([day]) => day === dayParam) ?? days[0];
    const ordered = [...(selected?.[1] ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.room.localeCompare(b.room));
    const at = (deps.now ?? Date.now)();
    const started = ordered.filter((showing) => hasStarted(showing, at));
    const upcoming = ordered.slice(started.length);
    const shown = c.req.query("all") === "1" ? upcoming : upcoming.slice(0, MAX_SHOWINGS);
    const readable = chainOfSlug(slug) === "t18" ? 0 : MAX_SHOWINGS;
    const views = await Promise.all(shown.slice(0, readable).map((showing) => hallOf(deps, showing.key, undefined, showing.theatreSlug)));
    const title = group?.title ?? movie;
    const huntQuery = queryString({ theatre: slug, movie });
    const linksOf = (showing: Showing) => ({
      href: withFrom(`/showings/${showing.key}?${queryString({ theatre: slug, movie: showing.movie.slug })}`, hereOf(c)),
      previewUrl: `/showings/${showing.key}/preview?${queryString({ theatre: slug })}`,
      showing,
      version: versions.size > 1 ? showing.movie.title : undefined,
    });
    return renderPage(c, deps, {
      title,
      section: "theatres",
      body: (
        <>
          <PageHeader
            title={title}
            description={withDuration(theatre?.name ?? slug, ordered)}
            back={{ href: backHref(c, withQuery(`/theatres/${slug}`, choices.selected)), label: copy.ui.common.actions.back }}
            actions={<LinkButton href={withFrom(`/hunts/new?${huntQuery}`, hereOf(c))} label={theatresUi.addHunt} icon="plus" variant="primary" />}
          />
          {programming === null ? <Notice tone="danger">{theatresUi.programmingError}</Notice> : null}
          <ShowingFilters choices={choices} keep={{ day: selected?.[0], from: fromOf(c) ?? undefined }} />
          {selected ? (
            <>
              <DayTabs days={days.map(([day]) => ({ day, label: formatDay(day) }))} selected={selected[0]} keep={{ ...choices.selected, from: fromOf(c) ?? undefined }} />
              <div class="grid gap-3">
                {started.map((showing) => (
                  <ShowingRow {...linksOf(showing)} started />
                ))}
                {shown.map((showing, index) => (
                  <ShowingRow
                    {...linksOf(showing)}
                    analysis={index < readable ? (views[index]?.analysis ?? null) : undefined}
                    price={views[index] ? lowestPrice(views[index]) : null}
                  />
                ))}
              </div>
              {upcoming.length > shown.length ? (
                <TextLink href={`?${queryString({ day: selected[0], ...choices.selected, from: fromOf(c) ?? undefined, all: "1" })}`} class="mt-3 inline-block">
                  {theatresUi.showAll(ordered.length)}
                </TextLink>
              ) : null}
            </>
          ) : (
            <Empty text={theatresUi.emptyShowings} />
          )}
        </>
      ),
    });
  });

  app.get("/search", async (c) => {
    const query = (c.req.query("q") ?? "").trim().slice(0, MAX_QUERY);
    const chosen = c.req.query("movie");
    if (chosen !== undefined && !SLUG.test(chosen)) return c.notFound();
    const catalog = query === "" && chosen === undefined ? [] : await loadCatalog(deps);
    const groups = groupCatalog(catalog ?? []);
    const results = catalog === null || query === "" ? [] : groupsOfResults(groups, searchMovies(catalog, query));
    const [only] = results;
    const exactSlug = normalizeTitle(query).replaceAll(" ", "-");
    const wanted = chosen ?? (catalog === null && exactSlug !== "" ? exactSlug : results.length === 1 && only ? only.slug : undefined);
    const group = wanted === undefined ? null : groupOfSlug(groups, wanted);
    const selected = group?.slug ?? wanted;
    const selectedTitle = group?.title ?? selected ?? "";
    const found = selected === undefined ? null : await loadGroupTheatres(deps, group?.variants ?? [{ slug: selected, title: selected }]);
    const theatres = found === null ? [] : await nearestFirst(deps, found.theatres);
    const showAll = c.req.query("all") === "1";
    const visible = showAll ? theatres : theatres.filter((item) => !item.far);
    const hidden = theatres.length - visible.length;
    const guessed = catalog === null && chosen === undefined;
    const showTheatres = selected !== undefined && !(guessed && theatres.length === 0);
    return renderPage(c, deps, {
      title: searchUi.title,
      section: "theatres",
      body: (
        <>
          <PageHeader title={searchUi.title} description={searchUi.description} back={{ href: "/theatres", label: copy.ui.common.actions.back }} />
          <FilterForm action="/search">
            <div class="w-full max-w-sm">
              <Field label={searchUi.label} for="q">
                <input id="q" name="q" type="search" value={query} placeholder={searchUi.placeholder} maxlength={MAX_QUERY} class={inputClass} />
              </Field>
            </div>
            <button type="submit" class={buttonClass("primary")}>
              {searchUi.button}
            </button>
          </FilterForm>
          {catalog === null ? <Notice tone="danger">{searchUi.catalogUnavailable}</Notice> : null}
          <div class="grid gap-6">
            {showTheatres ? (
              <Card title={searchUi.theatresTitle(selectedTitle)}>
                {theatres.length === 0 ? (
                  <p class="text-sm text-muted">{searchUi.noTheatres}</p>
                ) : (
                  <ul class="grid gap-2 sm:grid-cols-2">
                    {visible.map((item) => (
                      <li>
                        <a href={withFrom(`/theatres/${item.slug}/movies/${found?.versions.get(item.slug)?.[0]?.slug ?? selected}`, hereOf(c))} class="font-semibold hover:underline">
                          {item.name}
                        </a>
                        {item.km === null ? null : <span class="text-sm text-muted">{` · ${formatKm(item.km)}`}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {hidden > 0 ? (
                  <TextLink href={`/search?${queryString({ q: query, movie: selected, all: "1" })}`} class="mt-3 inline-block">
                    {theatresUi.showFar(hidden)}
                  </TextLink>
                ) : null}
              </Card>
            ) : null}
            {results.length > 0 ? (
              <Card title={searchUi.resultsTitle}>
                <div class="grid gap-3 md:grid-cols-2">
                  {results.map((movie) => (
                    <MovieCard
                      href={`/search?${queryString({ q: query, movie: movie.slug })}`}
                      title={movie.title}
                      poster={movie.poster}
                      formats={movie.formats}
                      detail={searchUi.dates(movie.firstDay === null ? null : formatDay(movie.firstDay), movie.lastDay === null ? null : formatDay(movie.lastDay))}
                    />
                  ))}
                </div>
              </Card>
            ) : null}
            {query !== "" && results.length === 0 && !showTheatres ? <Empty text={searchUi.empty} hint={searchUi.emptyHint} /> : null}
          </div>
        </>
      ),
    });
  });

  app.get("/performances/:localId/:performanceId", (c) => {
    const localId = c.req.param("localId");
    const performanceId = c.req.param("performanceId");
    if (!NUMERIC.test(localId) || !NUMERIC.test(performanceId)) return c.notFound();
    return c.redirect(`/showings/${localId}-${performanceId}${new URL(c.req.url).search}`, 301);
  });

  app.get("/showings/:key/preview", async (c) => {
    const key = c.req.param("key");
    const theatre = c.req.query("theatre");
    if (!SHOWING_KEY.test(key) || (theatre !== undefined && !SLUG.test(theatre))) return c.notFound();
    const huntParam = c.req.query("hunt");
    const huntId = huntParam !== undefined && deps.watcher.huntById(huntParam) !== null ? huntParam : undefined;
    const view = await hallOf(deps, key, huntId, theatre);
    if (!view) return c.html(<p class="mt-3 text-sm text-muted">{copy.ui.performance.hallError}</p>, 502);
    const options = { title: "", subtitle: "", labels: copy.hall.labels, formatTier, tiers: view.tiers, compact: true };
    return c.html(
      <HallPreview
        light={renderHallSvg(view.hall, view.occupancy, view.analysis, view.rule, { ...options, theme: "light" })}
        dark={renderHallSvg(view.hall, view.occupancy, view.analysis, view.rule, { ...options, theme: "dark" })}
        analysis={view.analysis}
        best={view.analysis.best.map(formatGroup)}
        prices={fullPrices(view)}
      />,
    );
  });

  app.get("/showings/:key", (c) => performancePage(c, deps));
}

async function performancePage(c: Context<AppEnv>, deps: AppDeps) {
  const ui = copy.ui.performance;
  const key = c.req.param("key") ?? "";
  const movie = c.req.query("movie");
  const theatre = c.req.query("theatre");
  if (!SHOWING_KEY.test(key)) return c.notFound();
  if ((movie !== undefined && !SLUG.test(movie)) || (theatre !== undefined && !SLUG.test(theatre))) return c.notFound();
  const huntParam = c.req.query("hunt");
  const huntId = huntParam !== undefined && deps.watcher.huntById(huntParam) !== null ? huntParam : undefined;
  const view = await hallOf(deps, key, huntId, theatre);
  if (!view) {
    return renderPage(c, deps, {
      title: ui.hallTitle,
      section: "theatres",
      body: (
        <>
          <PageHeader title={ui.hallTitle} back={{ href: backHref(c, "/theatres"), label: copy.ui.common.actions.back }} />
          <Notice tone="danger">{ui.hallError}</Notice>
        </>
      ),
    });
  }
  const { performance, hall, occupancy, analysis, rule } = view;
  const day = performance.startTime.slice(0, 10);
  const time = performance.startTime.slice(11, 16);
  const subtitle = ui.subtitle(performance.screenName, formatDay(day), time);
  const movieTitle = await movieTitleFor(deps, key, performance.title, theatre ? [theatre] : []);
  const svgOptions = { title: "", subtitle: "", labels: copy.hall.labels, formatTier, tiers: view.tiers, compact: true };
  const prices = fullPrices(view);
  const reductions = reducedPrices(view);
  const light = renderHallSvg(hall, occupancy, analysis, rule, { ...svgOptions, theme: "light" });
  const dark = renderHallSvg(hall, occupancy, analysis, rule, { ...svgOptions, theme: "dark" });
  const history = await loadHistory(deps, key);
  const programming = theatre ? await loadProgramming(deps, theatre) : null;
  const showing = [...(programming?.values() ?? [])].flat().find((item) => item.key === key);
  const buyUrl = view.cartUrl(movie);
  const huntHref = theatre && movie ? withFrom(`/hunts/new?${queryString({ theatre, movie, format: showing?.formatGroup, from: day, to: day })}`, hereOf(c)) : null;
  const back = fromOf(c) ?? (huntId !== undefined ? `/hunts/${huntId}#showings` : theatre && movie ? `/theatres/${theatre}/movies/${movie}?day=${day}` : "/theatres");
  return renderPage(c, deps, {
    title: movieTitle,
    section: "theatres",
    body: (
      <>
        <PageHeader
          title={movieTitle}
          description={withDuration(subtitle, showing ? [showing] : [])}
          back={{ href: back, label: copy.ui.common.actions.back }}
          actions={
            <>
              {huntHref ? <LinkButton href={huntHref} label={ui.addHunt} icon="plus" variant="outline" /> : null}
              {buyUrl ? <LinkButton href={buyUrl} label={copy.ui.common.actions.buy} icon="externalLink" variant="primary" external /> : null}
            </>
          }
        />
        {prices.length > 0 ? (
          <div class="-mt-3 mb-6 grid gap-1.5">
            <Chips items={prices} />
            {reductions.length > 0 ? <Chips items={reductions} tone="muted" /> : null}
          </div>
        ) : null}
        <div class="grid gap-6">
          <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label={ui.free} value={analysis.free} />
            <Stat label={ui.freeGood} value={analysis.freeInZone} tone={analysis.freeInZone > 0 ? "gold" : undefined} />
            <Stat label={ui.best} class="col-span-2 sm:col-span-1">
              {analysis.best.length === 0 ? <span class="text-sm text-muted">{ui.noBest}</span> : analysis.best.map((group) => <Badge tone="gold">{formatGroup(group)}</Badge>)}
            </Stat>
          </dl>
          <Card title={ui.hallTitle}>
            <HallPair dark={dark} light={light} />
          </Card>
          <TrendSection points={history} />
        </div>
        {history.length >= 2 ? <script src="/assets/chart.js" defer nonce={pageContext(c, deps).nonce}></script> : null}
      </>
    ),
  });
}
