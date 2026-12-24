import type { Context, Hono } from "hono";
import { formatGroup } from "../../format.js";
import type { HistoryPoint } from "../../history.js";
import type { HallView } from "../../watcher.js";
import type { CatalogMovie, IsoDay, Showing, Theatre } from "../../types.js";
import type { Settings } from "../../model.js";
import { chainOfSlug } from "../../circuits/index.js";
import { hasStarted } from "../../day-programme.js";
import { byDistance } from "../../distance.js";
import { normalizeTitle } from "../../uci.js";
import { searchMovies } from "../../movie-search.js";
import { groupCatalog, groupOfSlug, type MovieGroup, type MovieVariant } from "../../movie-groups.js";
import { pageContext, renderPage, type AppDeps, type AppEnv } from "../app.js";
import { PageScript } from "../layout.js";
import { ActionForm, Badge, Button, Card, Chips, cx, Empty, Field, inputClass, LinkButton, Notice, PageHeader, Rows, SectionTitle, Stat, TextLink, tileClass } from "../components.js";
import { CalendarMenu, calendarResponse, showingEvent } from "../parts/calendar.js";
import { DayTabs, FavouriteToggle, HallPair, HallPreview, MovieCard, RegionGroups, ShowingFilters, ShowingRow, StartedShowings, TheatreGroup, TrendSection, type TheatreListing } from "../parts/browse.js";
import { withDuration } from "../parts/duration.js";
import { filterChoices, matching } from "../parts/filters.js";
import { backHref, fromOf, hereOf, queryString, withFrom, withQuery } from "../parts/navigation.js";
import { fullPrices, lowestPrice, reducedPrices } from "../parts/prices.js";
import { movieTitleFor } from "../parts/titles.js";
import { ISO_DAY, SHOWING_KEY, SLUG } from "../../keys.js";
import { copy, formatDay, formatTime, localized } from "../i18n.js";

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

function matchesWords(theatre: Theatre, query: string): boolean {
  const names = normalizeTitle(`${theatre.name} ${theatre.city}`).split(" ");
  return normalizeTitle(query)
    .split(" ")
    .every((word) => names.some((name) => name.startsWith(word)));
}

function TheatreList(props: { theatres: Theatre[]; settings: Settings; from: string; hrefOf: TheatreListing["hrefOf"]; showFarHref: string | null; openRegions: boolean }) {
  const ui = copy.ui.theatres;
  const { home, radiusKm, favouriteTheatres } = props.settings;
  const listing: TheatreListing = { from: props.from, hrefOf: props.hrefOf, favourites: new Set(favouriteTheatres) };
  const favourites = props.theatres.filter((theatre) => listing.favourites.has(theatre.slug));
  const others = props.theatres.filter((theatre) => !listing.favourites.has(theatre.slug));
  if (home === null) {
    return (
      <>
        {favourites.length > 0 ? <TheatreGroup title={ui.favouritesTitle} listing={listing} theatres={byName(favourites)} /> : null}
        {others.length > 0 ? <RegionGroups regions={groupByRegion(others)} listing={listing} open={props.openRegions} /> : null}
      </>
    );
  }
  const starred = byDistance(favourites, home, null).near;
  const { near, far } = byDistance(others, home, radiusKm);
  const measured: TheatreListing = { ...listing, distances: new Map([...starred, ...near, ...far].map((item) => [item.theatre.slug, item.km])) };
  const groups = [
    { title: ui.favouritesTitle, items: starred },
    { title: ui.nearTitle(radiusKm), items: near },
    { title: ui.farTitle, items: props.showFarHref === null ? far : [] },
  ];
  return (
    <>
      {groups.map(({ title, items }) => (items.length === 0 ? null : <TheatreGroup title={title} listing={measured} theatres={items.map((item) => item.theatre)} />))}
      {far.length > 0 && props.showFarHref !== null ? <TextLink href={props.showFarHref}>{ui.showFar(far.length)}</TextLink> : null}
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

function withDetails(items: Array<{ slug: string; name: string }>, theatres: Theatre[]): Theatre[] {
  const known = new Map(theatres.map((theatre) => [theatre.slug, theatre]));
  return items.map((item) => known.get(item.slug) ?? { slug: item.slug, name: item.name, city: "", province: null, region: null, isLuxe: false, screens: [], lat: null, lon: null, chain: chainOfSlug(item.slug) });
}

async function loadMovieTheatres(deps: AppDeps, movie: string): Promise<Array<{ slug: string; name: string }>> {
  try {
    return (await deps.watcher.services.movieTheatres(movie)).map((item) => ({ slug: item.slug, name: item.name }));
  } catch {
    return [];
  }
}

async function filmByExactTitle(deps: AppDeps, slug: string, title: string): Promise<MovieGroup[]> {
  if (slug === "" || (await loadMovieTheatres(deps, slug)).length === 0) return [];
  return [{ slug, title, poster: null, firstDay: null, lastDay: null, formats: [], variants: [{ slug, title }] }];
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

function favouriteSaved(c: Context<AppEnv>): Response {
  return c.req.header("accept") === "application/json" ? c.body(null, 204) : c.redirect(backHref(c, "/theatres"), 303);
}

export function registerBrowseRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  const theatresUi = localized((all) => all.ui.theatres);
  const searchUi = localized((all) => all.ui.search);

  app.get("/search", (c) => c.redirect(`/theatres${new URL(c.req.url).search}`, 301));

  app.get("/theatres", async (c) => {
    const query = (c.req.query("q") ?? "").trim().slice(0, MAX_QUERY);
    const chosen = c.req.query("movie");
    if (chosen !== undefined && !SLUG.test(chosen)) return c.notFound();
    const settings = deps.watcher.config().settings;
    const theatres = await loadTheatres(deps);
    const venues = deps.watcher.services.venueStatus();
    const catalog = query === "" && chosen === undefined ? [] : await loadCatalog(deps);
    const groups = groupCatalog(catalog ?? []);
    const cinemas = (theatres ?? []).filter((theatre) => query === "" || matchesWords(theatre, query));
    const exactSlug = normalizeTitle(query).replaceAll(" ", "-");
    const films = catalog === null ? await filmByExactTitle(deps, cinemas.length === 0 ? "" : exactSlug, query) : query === "" ? [] : groupsOfResults(groups, searchMovies(catalog, query));
    const [onlyFilm] = films;
    const guess = catalog === null ? exactSlug : films.length === 1 ? (onlyFilm?.slug ?? "") : "";
    const wanted = chosen ?? (cinemas.length === 0 && guess !== "" ? guess : undefined);
    const group = wanted === undefined ? null : groupOfSlug(groups, wanted);
    const film = group?.slug ?? wanted;
    const found = film === undefined ? null : await loadGroupTheatres(deps, group?.variants ?? [{ slug: film, title: film }]);
    const isFilm = found !== null && (chosen !== undefined || catalog !== null || found.theatres.length > 0);
    const everyDistance = c.req.query("all") === "1";
    const listed = { settings, from: hereOf(c) };
    const header = isFilm
      ? { title: group?.title ?? film ?? "", ...(found.theatres.length === 0 ? {} : { description: searchUi.cinemaCount(found.theatres.length) }), back: { href: backHref(c, withQuery("/theatres", { q: films.length > 1 || cinemas.length > 0 ? query || undefined : undefined })), label: copy.ui.common.actions.back } }
      : { title: theatresUi.title, description: settings.home === null ? theatresUi.description : theatresUi.descriptionNear };
    return renderPage(c, deps, {
      title: header.title,
      section: "theatres",
      body: (
        <>
          <PageHeader {...header} />
          <form method="get" action="/theatres" class="mb-6 flex max-w-xl items-end gap-2">
            <div class="min-w-0 flex-1">
              <Field label={searchUi.label} for="q">
                <input id="q" name="q" type="search" value={query} placeholder={searchUi.placeholder} maxlength={MAX_QUERY} class={inputClass} />
              </Field>
            </div>
            <Button label={searchUi.button} icon="search" />
          </form>
          {theatres === null ? <Notice tone="danger">{theatresUi.loadError}</Notice> : null}
          {catalog === null ? <Notice tone="danger">{searchUi.catalogUnavailable}</Notice> : null}
          {venues.checkedAt === null && venues.probing ? <Notice>{theatresUi.venuesLoading(venues.venues)}</Notice> : null}
          {isFilm ? (
            found.theatres.length === 0 ? (
              <Empty text={searchUi.noTheatres} />
            ) : (
              <TheatreList
                {...listed}
                theatres={withDetails(found.theatres, theatres ?? [])}
                hrefOf={(theatre) => withFrom(`/theatres/${theatre.slug}/movies/${found.versions.get(theatre.slug)?.[0]?.slug ?? film}`, hereOf(c))}
                showFarHref={everyDistance ? null : withQuery("/theatres", { q: query || undefined, movie: film, all: "1" })}
                openRegions
              />
            )
          ) : (
            <>
              {cinemas.length > 0 && films.length > 0 ? (
                <p class="mb-4 flex flex-wrap gap-x-4 text-sm">
                  <TextLink href="#cinemas">{searchUi.cinemaCount(cinemas.length)}</TextLink>
                  <TextLink href="#films">{searchUi.filmCount(films.length)}</TextLink>
                </p>
              ) : null}
              {cinemas.length > 0 ? (
                <div id="cinemas">
                  <TheatreList
                    {...listed}
                    theatres={cinemas}
                    hrefOf={(theatre) => withFrom(`/theatres/${theatre.slug}`, query === "" && !everyDistance ? null : hereOf(c))}
                    showFarHref={everyDistance || query !== "" ? null : withQuery("/theatres", { all: "1" })}
                    openRegions={query !== ""}
                  />
                </div>
              ) : null}
              {films.length > 0 ? (
                <section id="films">
                  <SectionTitle>{searchUi.resultsTitle}</SectionTitle>
                  <div class="grid gap-3 md:grid-cols-2">
                    {films.map((movie) => (
                      <MovieCard
                        href={withQuery("/theatres", { q: query, movie: movie.slug })}
                        title={movie.title}
                        poster={movie.poster}
                        formats={movie.formats}
                        detail={searchUi.dates(movie.firstDay === null ? null : formatDay(movie.firstDay), movie.lastDay === null ? null : formatDay(movie.lastDay))}
                      />
                    ))}
                  </div>
                </section>
              ) : null}
              {cinemas.length === 0 && films.length === 0 ? <Empty text={query === "" ? theatresUi.empty : searchUi.empty} hint={query === "" ? undefined : searchUi.emptyHint} /> : null}
            </>
          )}
        </>
      ),
    });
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
            back={{ href: backHref(c, "/theatres"), label: copy.ui.common.actions.back }}
            actions={
              <>
                <ActionForm action={withQuery(`/theatres/${slug}/refresh`, { ...choices.selected, from: fromOf(c) ?? undefined })}>
                  <Button label={copy.ui.common.actions.refresh} icon="refreshCw" variant="outline" />
                </ActionForm>
                <FavouriteToggle slug={slug} favourite={deps.watcher.config().settings.favouriteTheatres.includes(slug)} from={hereOf(c)} variant="outline" />
              </>
            }
          />
          {programming === null ? <Notice tone="danger">{theatresUi.programmingError}</Notice> : null}
          {read?.failed ? <Notice>{theatresUi.refreshFailed(formatTime(read.readAt))}</Notice> : null}
          <ShowingFilters choices={choices} keep={{ from: fromOf(c) ?? undefined }} />
          {movies.length === 0 ? (
            <Empty text={theatresUi.emptyMovies} />
          ) : (
            <div class="grid gap-3 md:grid-cols-2">
              {movies.map(({ group, days }) => (
                <MovieCard
                  href={withFrom(withQuery(`/theatres/${slug}/movies/${group.slug}`, choices.selected), fromOf(c) === null ? null : hereOf(c))}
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
    return favouriteSaved(c);
  });

  app.post("/theatres/:slug/unfavourite", async (c) => {
    await deps.watcher.setFavourite(c.req.param("slug"), false);
    return favouriteSaved(c);
  });

  app.post("/theatres/:slug/refresh", async (c) => {
    const slug = c.req.param("slug");
    if (!SLUG.test(slug)) return c.notFound();
    const programming = await loadProgramming(deps, slug, true);
    const { selected } = filterChoices(c, [...(programming?.values() ?? [])].flat());
    return c.redirect(withQuery(`/theatres/${slug}`, { ...selected, from: fromOf(c) ?? undefined }), 303);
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
              {shown.length > 0 ? (
                <Rows class={cx("px-4", tileClass)}>
                  {shown.map((showing, index) => (
                    <ShowingRow
                      {...linksOf(showing)}
                      analysis={index < readable ? (views[index]?.analysis ?? null) : undefined}
                      price={views[index] ? lowestPrice(views[index]) : null}
                    />
                  ))}
                </Rows>
              ) : null}
              {upcoming.length > shown.length ? (
                <TextLink href={`?${queryString({ day: selected[0], ...choices.selected, from: fromOf(c) ?? undefined, all: "1" })}`} class="mt-3 inline-block">
                  {theatresUi.showAll(upcoming.length)}
                </TextLink>
              ) : null}
              {started.length > 0 ? (
                <StartedShowings count={started.length} open={upcoming.length === 0}>
                  {started.map((showing) => (
                    <ShowingRow {...linksOf(showing)} started />
                  ))}
                </StartedShowings>
              ) : null}
            </>
          ) : (
            <Empty text={theatresUi.emptyShowings} />
          )}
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
    return c.html(<HallPreview view={view} prices={fullPrices(view)} />);
  });

  app.get("/showings/:key", (c) => performancePage(c, deps));

  app.get("/showings/:key/calendar.ics", async (c) => {
    const request = showingRequest(c, deps);
    if (request === null) return c.notFound();
    const view = await hallOf(deps, request.key, request.huntId, request.theatre);
    if (!view) return c.text(copy.ui.performance.hallError, 502);
    return calendarResponse(c, (await showingDetails(deps, request, view)).event, (deps.now ?? Date.now)());
  });
}

interface ShowingRequest {
  key: string;
  movie: string | undefined;
  theatre: string | undefined;
  huntId: string | undefined;
}

function showingRequest(c: Context<AppEnv>, deps: AppDeps): ShowingRequest | null {
  const key = c.req.param("key") ?? "";
  const { movie, theatre, hunt } = c.req.query();
  if (!SHOWING_KEY.test(key) || [movie, theatre].some((slug) => slug !== undefined && !SLUG.test(slug))) return null;
  return { key, movie, theatre, huntId: hunt !== undefined && deps.watcher.huntById(hunt) !== null ? hunt : undefined };
}

function followedTheatre(deps: AppDeps, key: string): string | undefined {
  return Object.values(deps.watcher.state().hunts).find((hunt) => hunt.showings[key] !== undefined)?.showings[key]?.theatreSlug;
}

async function showingDetails(deps: AppDeps, request: ShowingRequest, view: HallView) {
  const { key, movie, huntId } = request;
  const { performance } = view;
  const slug = request.theatre ?? followedTheatre(deps, key);
  const title = await movieTitleFor(deps, key, performance.title, slug === undefined ? [] : [slug]);
  const programming = slug === undefined ? null : await loadProgramming(deps, slug);
  const showing = [...(programming?.values() ?? [])].flat().find((item) => item.key === key);
  const theatre = (await loadTheatres(deps))?.find((item) => item.slug === slug);
  const base = deps.watcher.config().settings.publicUrl?.replace(/\/+$/, "") ?? null;
  const url = base === null ? null : withQuery(`${base}/showings/${key}`, { hunt: huntId, movie, theatre: request.theatre });
  return { title, showing, event: showingEvent({ title, performance, showing, theatre, url }) };
}

async function performancePage(c: Context<AppEnv>, deps: AppDeps) {
  const ui = copy.ui.performance;
  const request = showingRequest(c, deps);
  if (request === null) return c.notFound();
  const { key, movie, theatre, huntId } = request;
  const view = await hallOf(deps, key, huntId, theatre);
  const section = huntId === undefined ? "theatres" : "hunts";
  if (!view) {
    return renderPage(c, deps, {
      title: ui.hallTitle,
      section,
      body: (
        <>
          <PageHeader title={ui.hallTitle} back={{ href: backHref(c, "/theatres"), label: copy.ui.common.actions.back }} />
          <Notice tone="danger">{ui.hallError}</Notice>
        </>
      ),
    });
  }
  const { performance, analysis } = view;
  const day = performance.startTime.slice(0, 10);
  const time = performance.startTime.slice(11, 16);
  const subtitle = ui.subtitle(performance.screenName, formatDay(day), time);
  const { title: movieTitle, showing, event } = await showingDetails(deps, request, view);
  const prices = fullPrices(view);
  const reductions = reducedPrices(view);
  const history = await loadHistory(deps, key);
  const started = hasStarted({ startsAt: performance.startTime }, (deps.now ?? Date.now)());
  const buyUrl = view.cartUrl(movie);
  const huntHref = theatre && movie ? withFrom(`/hunts/new?${queryString({ theatre, movie, format: showing?.formatGroup, from: day, to: day })}`, hereOf(c)) : null;
  const back = fromOf(c) ?? (huntId !== undefined ? `/hunts/${huntId}#showings` : theatre && movie ? `/theatres/${theatre}/movies/${movie}?day=${day}` : "/theatres");
  return renderPage(c, deps, {
    title: movieTitle,
    section,
    body: (
      <>
        <PageHeader
          title={movieTitle}
          description={withDuration(subtitle, showing ? [showing] : [])}
          back={{ href: back, label: copy.ui.common.actions.back }}
          actions={
            <>
              {buyUrl ? <LinkButton href={buyUrl} label={copy.ui.common.actions.buy} icon="externalLink" variant="primary" external class="sm:order-last" /> : null}
              {huntHref ? <LinkButton href={huntHref} label={ui.addHunt} icon="plus" variant="outline" /> : null}
              {started ? null : <CalendarMenu event={event} file={withQuery(`/showings/${key}/calendar.ics`, { hunt: huntId, movie, theatre })} />}
            </>
          }
        />
        {prices.length > 0 ? (
          <div class="-mt-3 mb-6">
            <Chips items={prices} />
          </div>
        ) : null}
        <div class="grid grid-cols-1 gap-6">
          <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label={ui.free} value={analysis.free} />
            <Stat label={ui.freeGood} value={analysis.freeInZone} tone={analysis.freeInZone > 0 ? "gold" : undefined} />
            <Stat label={ui.best} class="col-span-2 sm:col-span-1">
              {analysis.best.length === 0 ? <span class="text-sm text-muted">{ui.noBest}</span> : analysis.best.map((group) => <Badge tone="gold">{formatGroup(group)}</Badge>)}
            </Stat>
          </dl>
          <Card title={ui.hallTitle}>
            <HallPair view={view} />
          </Card>
          {reductions.length > 0 ? <Chips items={reductions} tone="muted" /> : null}
          <TrendSection points={history} />
        </div>
        {history.length >= 2 ? <PageScript name="chart.js" context={pageContext(c, deps)} /> : null}
      </>
    ),
  });
}
