import type { Hono } from "hono";
import { SHOWING_KEY } from "../../keys.js";
import { romeToday } from "../../dates.js";
import type { EventEntry } from "../../events.js";
import { renderPage, type AppDeps, type AppEnv } from "../app.js";
import { Badge, Button, cx, Empty, inputClass, LinkButton, PageHeader, Rows, SectionTitle, textLinkClass, tileClass, type Tone } from "../components.js";
import { hereOf, withQuery } from "../parts/navigation.js";
import { copy, formatDay, formatTime, localized } from "../i18n.js";

const ui = localized((all) => all.ui.log);
const PAGE_SIZE = 50;
const ROUND = "round";
const KIND_TONES: Record<string, Tone> = {
  newShowing: "success",
  seatsFreed: "gold",
  lastSeats: "neutral",
  cancelled: "danger",
  moved: "neutral",
  error: "danger",
  telegramError: "danger",
};

function kindLabel(kind: string): string {
  return (ui.kinds as Record<string, string>)[kind] ?? kind;
}

function detailOf(entry: EventEntry): string {
  const detail = entry.detail ?? "";
  return entry.kind === ROUND && /^\d+$/.test(detail) ? copy.ui.home.showings(Number(detail)) : detail;
}

function showingLink(entry: EventEntry, here: string): string | null {
  if (entry.key === null || !SHOWING_KEY.test(entry.key)) return null;
  return withQuery(`/showings/${entry.key}`, { hunt: entry.huntId ?? undefined, from: here });
}

function byDay(entries: EventEntry[]): Array<[string, EventEntry[]]> {
  return [...Map.groupBy(entries, (entry) => romeToday(new Date(entry.t)))];
}

function pageNumber(text: string | undefined, pages: number): number {
  const page = /^\d{1,4}$/.test(text ?? "") ? Number(text) : 1;
  return Math.min(Math.max(page, 1), pages);
}

function Select(props: { name: string; label: string; value: string; options: Array<[string, string]> }) {
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <label for={props.name} class="text-sm font-semibold">
        {props.label}
      </label>
      <select id={props.name} name={props.name} class={inputClass}>
        {props.options.map(([value, label]) => (
          <option value={value} selected={value === props.value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}

function EventRow(props: { entry: EventEntry; huntName: string | null; link: string | null }) {
  const { entry, link } = props;
  const detail = detailOf(entry);
  return (
    <li class="relative flex flex-wrap items-center gap-x-3 px-4 py-2 text-sm sm:grid sm:py-3 sm:grid-cols-[3rem_11rem_minmax(0,1fr)_minmax(0,18rem)]">
      <time datetime={new Date(entry.t).toISOString()} class="font-semibold tabular-nums">
        {formatTime(entry.t)}
      </time>
      <span>
        <Badge tone={KIND_TONES[entry.kind] ?? "muted"}>{kindLabel(entry.kind)}</Badge>
      </span>
      <div class="flex min-w-0 basis-full flex-wrap gap-x-3 sm:contents">
        <span class="min-w-0 wrap-anywhere">
          {link === null ? (
            detail
          ) : (
            <a href={link} class={cx(textLinkClass, "after:absolute after:inset-0")}>
              {detail === "" ? ui.openShowing : detail}
            </a>
          )}
        </span>
        {props.huntName === null ? null : <span class="min-w-0 truncate text-muted sm:text-right">{props.huntName}</span>}
      </div>
    </li>
  );
}

export function registerLogRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  app.get("/log", async (c) => {
    const huntFilter = c.req.query("hunt") ?? "";
    const kindFilter = c.req.query("kind") ?? "";
    const hunts = deps.watcher.config().hunts;
    const names = new Map(hunts.map((hunt) => [hunt.id, hunt.name]));
    const all = await deps.watcher.events();
    const matching = all.filter((entry) => (huntFilter === "" || entry.huntId === huntFilter) && (kindFilter === "" ? entry.kind !== ROUND : entry.kind === kindFilter));
    const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
    const page = pageNumber(c.req.query("page"), pages);
    const entries = matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const kinds = [...new Set([...Object.keys(ui.kinds), ...all.map((entry) => entry.kind)])];
    const pageHref = (target: number) => withQuery("/log", { hunt: huntFilter || undefined, kind: kindFilter || undefined, page: target === 1 ? undefined : String(target) });
    const huntNameOf = (entry: EventEntry) => (entry.huntId === null || huntFilter !== "" ? null : (names.get(entry.huntId) ?? ui.deletedHunt));
    return renderPage(c, deps, {
      title: ui.title,
      section: "hunts",
      body: (
        <>
          <PageHeader title={ui.title} description={ui.description} back={{ href: names.has(huntFilter) ? `/hunts/${huntFilter}` : "/", label: copy.ui.common.actions.back }} />
          <form method="get" action="/log" class="mb-6 grid min-w-0 grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Select name="hunt" label={ui.filters.hunt} value={huntFilter} options={[["", ui.filters.all], ...hunts.map((hunt): [string, string] => [hunt.id, hunt.name])]} />
            <Select name="kind" label={ui.filters.kind} value={kindFilter} options={[["", ui.filters.allKinds], ...kinds.map((kind): [string, string] => [kind, kindLabel(kind)])]} />
            <div>
              <Button label={ui.filters.apply} icon="search" variant="outline" />
            </div>
          </form>
          {entries.length === 0 ? <Empty text={ui.empty} /> : null}
          <div class="flex flex-col gap-6">
            {byDay(entries).map(([day, dayEntries]) => (
              <section>
                <SectionTitle>{formatDay(day)}</SectionTitle>
                <Rows class={tileClass}>
                  {dayEntries.map((entry) => (
                    <EventRow entry={entry} huntName={huntNameOf(entry)} link={showingLink(entry, hereOf(c))} />
                  ))}
                </Rows>
              </section>
            ))}
          </div>
          {pages > 1 ? (
            <nav aria-label={ui.pages.label} class="mt-6 flex flex-wrap items-center justify-between gap-3">
              {page > 1 ? <LinkButton href={pageHref(page - 1)} label={ui.pages.newer} variant="outline" /> : <span />}
              <span class="text-sm text-muted">{ui.pages.current(page, pages)}</span>
              {page < pages ? <LinkButton href={pageHref(page + 1)} label={ui.pages.older} variant="outline" /> : <span />}
            </nav>
          ) : null}
        </>
      ),
    });
  });
}
