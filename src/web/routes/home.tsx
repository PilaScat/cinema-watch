import type { Hono } from "hono";
import type { Hunt, HuntState } from "../../model.js";
import { backTo, renderPage, type AppDeps, type AppEnv } from "../app.js";
import { ActionForm, Badge, Button, Card, cx, displayClass, Empty, LinkButton, Notice, PageHeader, TextLink } from "../components.js";
import { NotReceivingNotice } from "../parts/destinations.js";
import { huntSummary, RoundActions, RoundTimes, StateBadge } from "../parts/hunt-actions.js";
import { windowEnded } from "../../watcher-rules.js";
import { reloadDelay } from "../parts/reload.js";
import { copy } from "../i18n.js";

const MUTE_MS = 24 * 60 * 60_000;

function HuntCard(props: { hunt: Hunt; state: HuntState | undefined; theatres: Record<string, string>; now: number }) {
  const { hunt, state, now } = props;
  const ui = copy.ui.home;
  const showings = Object.values(state?.showings ?? {});
  const withSeats = showings.filter((showing) => showing.seats?.ok === true).length;
  const pending = state?.pendingMovieSlugs.length ?? 0;
  return (
    <Card>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <a href={`/hunts/${hunt.id}`} class={cx(displayClass, "hover:underline")}>
              {hunt.name}
            </a>
            <StateBadge hunt={hunt} state={state} now={now} />
          </div>
          <p class="mt-1 text-sm text-muted">{huntSummary(hunt, props.theatres)}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <RoundActions hunt={hunt} state={state} now={now} size="sm" />
        </div>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 text-sm">
        <Badge tone="neutral">{ui.showings(showings.length)}</Badge>
        <Badge tone={withSeats > 0 ? "gold" : "muted"}>{ui.withSeats(withSeats)}</Badge>
        {pending > 0 ? <Badge>{ui.pendingMovies(pending)}</Badge> : null}
        <span class="sm:ml-auto">
          <RoundTimes hunt={hunt} state={state} now={now} />
        </span>
      </div>
    </Card>
  );
}

export function registerHomeRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  const now = deps.now ?? Date.now;

  app.get("/", async (c) => {
    const ui = copy.ui.home;
    const config = deps.watcher.config();
    const state = deps.watcher.state();
    let theatres: Record<string, string> = {};
    try {
      theatres = Object.fromEntries((await deps.watcher.services.theatres()).map((theatre) => [theatre.slug, theatre.name]));
    } catch {
      theatres = {};
    }
    const current = config.hunts.filter((hunt) => hunt.archivedAt === null);
    const archived = config.hunts.filter((hunt) => hunt.archivedAt !== null);
    const hasDestination = deps.watcher.hasDestination();
    return renderPage(c, deps, {
      title: ui.title,
      section: "hunts",
      reloadAfter: reloadDelay(deps.watcher, current, now()),
      body: (
        <>
          <PageHeader
            title={ui.title}
            description={ui.description}
            actions={
              <>
                <LinkButton href="/log" label={copy.ui.log.title} icon="scrollText" variant="outline" />
                {current.length > 0 ? (
                  <ActionForm action="/hunts/refresh">
                    <Button label={ui.refreshAll} icon="refreshCw" />
                  </ActionForm>
                ) : null}
                <LinkButton href="/hunts/new" label={ui.addHunt} icon="plus" variant="primary" class="max-sm:order-first" />
              </>
            }
          />
          {hasDestination ? null : (
            <Notice>
              {ui.noDestination}{" "}
              <TextLink href="/settings">{ui.noDestinationLink}</TextLink>
            </Notice>
          )}
          <NotReceivingNotice watcher={deps.watcher} hunts={current} />
          {current.length === 0 ? (
            <Empty text={ui.empty} hint={ui.emptyHint} />
          ) : (
            <div class="grid gap-4">
              {current.map((hunt) => (
                <HuntCard hunt={hunt} state={state.hunts[hunt.id]} theatres={theatres} now={now()} />
              ))}
            </div>
          )}
          {archived.length > 0 ? (
            <details class="mt-8">
              <summary class={cx("cursor-pointer text-muted", displayClass)}>{ui.archived(archived.length)}</summary>
              <div class="mt-4 grid gap-4">
                {archived.map((hunt) => (
                  <HuntCard hunt={hunt} state={state.hunts[hunt.id]} theatres={theatres} now={now()} />
                ))}
              </div>
            </details>
          ) : null}
        </>
      ),
    });
  });

  app.post("/hunts/refresh", async (c) => {
    await deps.watcher.runNow();
    return backTo(c);
  });

  app.post("/hunts/:id/restore", async (c) => {
    const id = c.req.param("id");
    const hunt = deps.watcher.huntById(id);
    if (hunt === null) return c.notFound();
    if (windowEnded(hunt, (deps.now ?? Date.now)())) return c.redirect(`/hunts/${id}/edit?restore=dates`, 303);
    await deps.watcher.restore(id);
    return c.redirect(`/hunts/${id}`, 303);
  });

  app.post("/hunts/:id/:action{(refresh|mute|resume|pause|bought)}", async (c) => {
    const id = c.req.param("id");
    const hunt = deps.watcher.huntById(id);
    if (hunt === null) return c.notFound();
    const action = c.req.param("action");
    if (action === "resume" && !hunt.enabled && windowEnded(hunt, (deps.now ?? Date.now)())) return c.redirect(`/hunts/${id}/edit?restore=dates`, 303);
    if (action === "refresh") await deps.watcher.runNow(id);
    if (action === "mute") await deps.watcher.mute(id, MUTE_MS);
    if (action === "resume") await deps.watcher.resume(id);
    if (action === "pause") await deps.watcher.pause(id);
    if (action === "bought") await deps.watcher.markBought(id);
    return backTo(c);
  });
}
