import type { Hono } from "hono";
import { SHOWING_KEY } from "../../keys.js";
import { romeToday } from "../../dates.js";
import type { EventEntry } from "../../events.js";
import { renderPage, type AppDeps, type AppEnv } from "../app.js";
import { Badge, Button, Card, Empty, inputClass, PageHeader, Rows, TextLink, tileClass, type Tone } from "../components.js";
import { hereOf } from "../parts/navigation.js";
import { copy, formatDay, formatTime, localized } from "../i18n.js";

const ui = localized((all) => all.ui.log);
const EVENTS_SHOWN = 500;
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

function timeOf(entry: EventEntry): string {
  return `${formatDay(romeToday(new Date(entry.t)))} ${formatTime(entry.t)}`;
}

function detailOf(entry: EventEntry): string {
  const detail = entry.detail ?? "";
  return entry.kind === "round" && /^\d+$/.test(detail) ? copy.ui.home.showings(Number(detail)) : detail;
}

function showingLink(entry: EventEntry, here: string): string | null {
  if (entry.key === null || !SHOWING_KEY.test(entry.key)) return null;
  return `/showings/${entry.key}?${new URLSearchParams({ ...(entry.huntId === null ? {} : { hunt: entry.huntId }), from: here }).toString()}`;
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

export function registerLogRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  app.get("/log", async (c) => {
    const huntFilter = c.req.query("hunt") ?? "";
    const kindFilter = c.req.query("kind") ?? "";
    const hunts = deps.watcher.config().hunts;
    const names = new Map(hunts.map((hunt) => [hunt.id, hunt.name]));
    const all = await deps.watcher.events(EVENTS_SHOWN);
    const entries = all.filter((entry) => (huntFilter === "" || entry.huntId === huntFilter) && (kindFilter === "" || entry.kind === kindFilter));
    const kinds = [...new Set([...Object.keys(ui.kinds), ...all.map((entry) => entry.kind)])];
    return renderPage(c, deps, {
      title: ui.title,
      section: "hunts",
      body: (
        <>
          <PageHeader title={ui.title} description={ui.description} back={{ href: names.has(huntFilter) ? `/hunts/${huntFilter}` : "/", label: copy.ui.common.actions.back }} />
          <Card class="mb-4">
            <form method="get" action="/log" class="grid min-w-0 items-end gap-3 sm:grid-cols-3">
              <Select name="hunt" label={ui.filters.hunt} value={huntFilter} options={[["", ui.filters.all], ...hunts.map((hunt): [string, string] => [hunt.id, hunt.name])]} />
              <Select name="kind" label={ui.filters.kind} value={kindFilter} options={[["", ui.filters.allKinds], ...kinds.map((kind): [string, string] => [kind, kindLabel(kind)])]} />
              <div>
                <Button label={ui.filters.apply} icon="search" variant="outline" />
              </div>
            </form>
          </Card>
          {entries.length === 0 ? (
            <Empty text={ui.empty} />
          ) : (
            <Rows class={tileClass}>
              {entries.map((entry) => {
                const link = showingLink(entry, hereOf(c));
                const huntName = entry.huntId === null ? null : (names.get(entry.huntId) ?? ui.deletedHunt);
                return (
                  <li class="grid min-w-0 gap-1 px-4 py-3 text-sm sm:grid-cols-[9rem_12rem_11rem_1fr] sm:gap-3">
                    <span class="text-muted">{timeOf(entry)}</span>
                    <span class="min-w-0 truncate font-semibold">{huntName ?? ""}</span>
                    <span>
                      <Badge tone={KIND_TONES[entry.kind] ?? "muted"}>{kindLabel(entry.kind)}</Badge>
                    </span>
                    <span class="min-w-0 break-words">
                      {detailOf(entry)}
                      {link ? (
                        <TextLink href={link} class="ml-2">
                          {ui.openShowing}
                        </TextLink>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </Rows>
          )}
        </>
      ),
    });
  });
}
