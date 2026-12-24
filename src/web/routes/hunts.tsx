import type { Hono } from "hono";
import { createHunt, issueLines } from "../../config.js";
import { SLUG } from "../../keys.js";
import type { Hunt } from "../../model.js";
import type { Theatre } from "../../types.js";
import { pageContext, renderPage, type AppDeps, type AppEnv } from "../app.js";
import { PageScript } from "../layout.js";
import { ActionForm, Button, LinkButton, Notice, PageHeader, TextLink } from "../components.js";
import { absoluteSummary, bodyText, noErrors, splitErrors, type FieldErrors } from "../parts/forms.js";
import { ErrorList, HuntFormBody, huntFieldOf, huntOfValues, preferListed, valuesOfBody, valuesOfHunt, valuesOfQuery, type HuntValues } from "../parts/hunt-form.js";
import { huntSummary, isActive, MoreActions, RoundActions, RoundTimes, StateBadge } from "../parts/hunt-actions.js";
import { automaticName } from "../parts/hunt-name.js";
import { destinationErrors, DestinationTestForm, editsOf, NotReceivingNotice } from "../parts/destinations.js";
import { HallZonesCard, PendingCard, ShowingsCard } from "../parts/hunt-status.js";
import { listedMovies, MAX_MOVIE_THEATRES } from "../parts/movies.js";
import { backHref, fromOf, withFrom } from "../parts/navigation.js";
import { reloadDelay } from "../parts/reload.js";
import { copy, localized } from "../i18n.js";

type PageContext = Parameters<typeof renderPage>[0];

const ui = localized((all) => all.ui.hunts);
const common = localized((all) => all.ui.common);
const tickets = localized((all) => all.ui.tickets);

async function loadTheatres(deps: AppDeps): Promise<Theatre[] | null> {
  try {
    return await deps.watcher.services.theatres();
  } catch {
    return null;
  }
}

export function registerHuntsRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  const watcher = deps.watcher;

  function findHunt(id: string): Hunt | null {
    return watcher.huntById(id);
  }

  function blankHunt(): Hunt {
    return createHunt({ name: "", theatres: [], movie: { kind: "slug", slugs: [] } }, watcher.config().settings);
  }

  async function statusPage(c: PageContext, hunt: Hunt) {
    const theatreNames = Object.fromEntries((await loadTheatres(deps) ?? []).map((theatre) => [theatre.slug, theatre.name]));
    const state = watcher.state().hunts[hunt.id];
    const now = (deps.now ?? Date.now)();
    const sent = c.req.query("sent");
    return renderPage(c, deps, {
      title: hunt.name,
      section: "hunts",
      reloadAfter: reloadDelay(watcher, [hunt], now),
      body: (
        <>
          <PageHeader
            title={hunt.name}
            description={huntSummary(hunt, theatreNames)}
            back={{ href: backHref(c, "/"), label: common.actions.back }}
            meta={
              <>
                <StateBadge hunt={hunt} state={state} now={now} />
                <RoundTimes hunt={hunt} state={state} now={now} />
              </>
            }
            actions={
              <>
                <LinkButton href={`/hunts/${hunt.id}/edit`} label={common.actions.edit} icon="pencil" variant="outline" />
                <RoundActions hunt={hunt} state={state} now={now} size="md" />
                {hunt.archivedAt === null ? (
                  <ActionForm action={`/hunts/${hunt.id}/bought`}>
                    <Button label={ui.actions.bought} icon="ticket" variant="outline" confirm={ui.actions.confirmBought} />
                  </ActionForm>
                ) : null}
                <MoreActions hunt={hunt} />
              </>
            }
          />
          {c.req.query("saved") === "1" ? <Notice tone="success">{ui.saved}</Notice> : null}
          {sent === "ok" ? <Notice tone="success">{ui.sent.ok}</Notice> : null}
          {sent === "fail" ? <Notice tone="danger">{ui.sent.fail}</Notice> : null}
          <NotReceivingNotice watcher={watcher} hunts={[hunt]} />
          {hunt.archivedAt === null ? null : (
            <Notice tone="muted">
              {tickets.afterBought} <TextLink href="/tickets">{tickets.afterBoughtLink}</TextLink>
            </Notice>
          )}
          <div class="flex flex-col gap-4">
            <PendingCard hunt={hunt} state={state} />
            <ShowingsCard hunt={hunt} state={state} theatreNames={theatreNames} />
            <HallZonesCard hunt={hunt} state={state} />
          </div>
        </>
      ),
    });
  }

  async function formPage(c: PageContext, page: { hunt: Hunt | null; base: Hunt; values: HuntValues; errors: FieldErrors; status: 200 | 400; restore?: boolean }) {
    const { hunt } = page;
    const theatres = await loadTheatres(deps);
    const movies = await listedMovies(deps, page.values.theatres);
    const values = page.status === 200 ? preferListed(page.values, movies) : page.values;
    const zone = absoluteSummary(page.base.zone);
    const restore = hunt !== null && !isActive(hunt) && (page.restore === true || c.req.query("restore") === "dates");
    const title = hunt ? ui.titleEdit : ui.titleNew;
    const context = pageContext(c, deps);
    return renderPage(c, deps, {
      title,
      section: "hunts",
      status: page.status,
      body: (
        <>
          <PageHeader title={title} description={hunt ? hunt.name : ui.descriptionNew} back={{ href: backHref(c, hunt ? `/hunts/${hunt.id}` : "/"), label: common.actions.back }} />
          <ErrorList errors={page.errors.general} />
          {restore ? <Notice>{ui.restoreDates}</Notice> : null}
          <DestinationTestForm />
          <HuntFormBody
            values={values}
            errors={page.errors}
            theatres={theatres}
            settings={watcher.config().settings}
            movies={movies}
            savedDestinations={watcher.destinationViews(page.base.extraNotifications)}
            zoneKept={zone ? ui.fields.zoneKept(zone.rows, zone.seats) : undefined}
            action={withFrom(hunt ? `/hunts/${hunt.id}` : "/hunts", fromOf(c))}
            restore={restore}
          />
          <PageScript name="theatre-picker.js" context={context} />
          <PageScript name="movie-picker.js" context={context} />
        </>
      ),
    });
  }

  async function saveHunt(c: PageContext, hunt: Hunt | null) {
    const base = hunt ?? blankHunt();
    const body = await c.req.parseBody({ all: true });
    const values = valuesOfBody(body);
    const restore = bodyText(body, "restore") === "1";
    const fields = destinationErrors(values.destinations);
    if (Object.keys(fields).length > 0) return formPage(c, { hunt, base, values, errors: { fields, general: [] }, status: 400, restore });
    const typed = huntOfValues(values, base);
    const name = typed.name === "" ? await automaticName(deps, typed) : typed.name;
    const built = (current: Hunt): Hunt => {
      const next = { ...huntOfValues(values, current), name };
      return restore ? { ...next, archivedAt: null, enabled: next.enabled || next.archivedAt === null } : next;
    };
    const result = await watcher.saveConfig(
      (config) => ({
        ...config,
        hunts: hunt ? config.hunts.map((item) => (item.id === hunt.id ? built(item) : item)) : [...config.hunts, built(base)],
      }),
      editsOf(values.destinations),
    );
    if (result.ok) return c.redirect(`/hunts/${base.id}?saved=1`, 303);
    const { hunts } = watcher.config();
    const index = hunt ? hunts.findIndex((item) => item.id === hunt.id) : hunts.length;
    return formPage(c, { hunt, base, values, errors: splitErrors(issueLines(result.issues, copy.validation), `hunts[${index}].`, huntFieldOf), status: 400, restore });
  }

  app.get("/hunts/new", (c) => {
    const base = blankHunt();
    return formPage(c, { hunt: null, base, values: valuesOfQuery(base, c.req.query()), errors: noErrors(), status: 200 });
  });

  app.post("/hunts", (c) => saveHunt(c, null));

  app.get("/api/movies", async (c) => {
    const query = c.req.query("theatres");
    const theatres = (query ?? "").split(",").map((slug) => slug.trim()).filter((slug) => slug !== "");
    if (query === undefined || theatres.length > MAX_MOVIE_THEATRES || !theatres.every((slug) => SLUG.test(slug))) return c.json({ error: "invalid theatres" }, 400);
    const movies = await listedMovies(deps, theatres);
    if (movies === null) return c.json({ error: "programming unavailable" }, 502);
    return c.json(movies);
  });

  app.get("/hunts/:id", (c) => {
    const hunt = findHunt(c.req.param("id"));
    if (!hunt) return c.notFound();
    return statusPage(c, hunt);
  });

  app.get("/hunts/:id/edit", (c) => {
    const hunt = findHunt(c.req.param("id"));
    if (!hunt) return c.notFound();
    return formPage(c, { hunt, base: hunt, values: valuesOfHunt(hunt), errors: noErrors(), status: 200 });
  });

  app.post("/hunts/:id", (c) => {
    const hunt = findHunt(c.req.param("id"));
    if (!hunt) return c.notFound();
    return saveHunt(c, hunt);
  });

  app.post("/hunts/:id/delete", async (c) => {
    const hunt = findHunt(c.req.param("id"));
    if (!hunt) return c.notFound();
    await watcher.saveConfig((config) => ({ ...config, hunts: config.hunts.filter((item) => item.id !== hunt.id) }));
    return c.redirect("/", 303);
  });

  app.post("/hunts/:id/confirm", async (c) => {
    const hunt = findHunt(c.req.param("id"));
    if (!hunt) return c.notFound();
    const slug = bodyText(await c.req.parseBody({ all: true }), "slug");
    if (SLUG.test(slug)) await watcher.confirmMovie(hunt.id, slug);
    return c.redirect(`/hunts/${hunt.id}`, 303);
  });

  app.post("/hunts/:id/send", async (c) => {
    const hunt = findHunt(c.req.param("id"));
    if (!hunt) return c.notFound();
    const sent = await watcher.sendSnapshot(hunt.id);
    return c.redirect(`/hunts/${hunt.id}?sent=${sent ? "ok" : "fail"}`, 303);
  });
}
