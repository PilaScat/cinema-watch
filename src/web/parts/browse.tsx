import type { Child } from "hono/jsx";
import { raw } from "hono/html";
import { renderTrendSvg } from "../../chart-svg.js";
import { romeMidnightsBetween } from "../../dates.js";
import { formatGroup } from "../../format.js";
import { hallLegend, renderHallSvg } from "../../hall-svg.js";
import type { HistoryPoint } from "../../history.js";
import type { HallRenderOptions, SeatAnalysis, Showing, Theatre, ThemeName } from "../../types.js";
import type { HallView } from "../../watcher.js";
import { Badge, Button, Card, cx, displayClass, Icon, linkTileClass, PreviewButton, PreviewPanel, rowLinkClass, Rows, SectionTitle, selectedClass, tileClass } from "../components.js";
import { copy, formatDayOf, formatDayTime, formatKm, formatTier } from "../i18n.js";
import type { FilterChoices } from "./filters.js";
import { queryString, withFrom, type PageQuery } from "./navigation.js";

const TREND_WIDTH = 640;
const TREND_HEIGHT = 240;

function kmLabel(city: string, km: number | null | undefined): string {
  return km === null || km === undefined ? city : [city, formatKm(km)].filter((part) => part !== "").join(" · ");
}

export function FavouriteToggle(props: { slug: string; favourite: boolean; from: string; variant?: "ghost" | "outline" }) {
  const ui = copy.ui.theatres;
  const { slug, favourite } = props;
  return (
    <form
      method="post"
      action={withFrom(`/theatres/${slug}/${favourite ? "unfavourite" : "favourite"}`, props.from)}
      data-favourite={String(favourite)}
      data-add={ui.addFavourite}
      data-remove={ui.removeFavourite}
      class="shrink-0"
    >
      <Button label={favourite ? ui.removeFavourite : ui.addFavourite} icon="star" size="icon" variant={props.variant ?? "ghost"} iconClass={favourite ? "fill-current" : undefined} />
    </form>
  );
}

export interface TheatreListing {
  distances?: Map<string, number | null> | undefined;
  favourites: ReadonlySet<string>;
  from: string;
  hrefOf: (theatre: Theatre) => string;
}

export function TheatreRows(props: { listing: TheatreListing; theatres: Theatre[] }) {
  const ui = copy.ui.theatres;
  const { listing } = props;
  return (
    <ul class="-mb-px grid sm:grid-cols-2 sm:gap-x-8">
      {props.theatres.map((theatre) => (
        <li class="flex items-center gap-2 border-b border-border">
          <a href={listing.hrefOf(theatre)} class={rowLinkClass}>
            <span class="font-semibold">{theatre.name}</span>
            <span class="basis-full text-sm text-muted">
              {[kmLabel(theatre.city, listing.distances?.get(theatre.slug)), ui.chains[theatre.chain], theatre.isLuxe ? ui.luxe : "", theatre.screens.join(", ")].filter((part) => part !== "").join(" · ")}
            </span>
          </a>
          <FavouriteToggle slug={theatre.slug} favourite={listing.favourites.has(theatre.slug)} from={listing.from} />
        </li>
      ))}
    </ul>
  );
}

export function TheatreGroup(props: { title: string; listing: TheatreListing; theatres: Theatre[] }) {
  return (
    <section class="mb-6">
      <SectionTitle>{props.title}</SectionTitle>
      <div class={cx("overflow-hidden px-4", tileClass)}>
        <TheatreRows listing={props.listing} theatres={props.theatres} />
      </div>
    </section>
  );
}

export function RegionGroups(props: { regions: Array<[string, Theatre[]]>; listing: TheatreListing; open: boolean }) {
  return (
    <Rows class={cx("mb-6 overflow-hidden", tileClass)}>
      {props.regions.map(([region, theatres]) => (
        <li>
          <details open={props.open} class="px-4">
            <summary class="cursor-pointer py-3 font-semibold">{`${region} (${theatres.length})`}</summary>
            <TheatreRows listing={props.listing} theatres={theatres} />
          </details>
        </li>
      ))}
    </Rows>
  );
}

export function MovieCard(props: { href: string; title: string; poster: string | null; formats: string[]; detail: string }) {
  return (
    <a href={props.href} class={cx("flex gap-3 p-3", linkTileClass)}>
      {props.poster ? (
        <img src={props.poster} alt="" loading="lazy" class="h-28 w-20 shrink-0 rounded-md object-cover" />
      ) : (
        <div class="flex h-28 w-20 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted">
          <Icon name="film" class="size-6" />
        </div>
      )}
      <div class="min-w-0">
        <p class="font-semibold">{props.title}</p>
        {props.detail === "" ? null : <p class="mt-1 text-sm text-muted">{props.detail}</p>}
        <div class="mt-2 flex flex-wrap gap-1.5">
          {props.formats.map((format) => (
            <Badge>{format}</Badge>
          ))}
        </div>
      </div>
    </a>
  );
}

export function DayTabs(props: { days: Array<{ day: string; label: string }>; selected: string; keep: PageQuery }) {
  return (
    <nav aria-label={copy.ui.theatres.daysLabel} data-scroll-row class="mb-4 flex gap-2 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1 sm:flex-wrap">
      {props.days.map((item) => (
        <a
          href={`?${queryString({ day: item.day, ...props.keep })}`}
          aria-current={item.day === props.selected ? "page" : undefined}
          class={cx(
            "shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold",
            item.day === props.selected ? selectedClass : "border-border bg-surface hover:bg-surface-2",
          )}
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}

function FilterLinks(props: { label: string; all: string; options: string[]; selected: string | undefined; hrefOf: (value: string | undefined) => string }) {
  if (props.options.length < 2) return null;
  return (
    <nav aria-label={props.label} class="flex flex-wrap gap-1.5">
      {[undefined, ...props.options].map((option) => (
        <a
          href={props.hrefOf(option)}
          aria-current={option === props.selected ? "true" : undefined}
          class={cx(
            "rounded-full border px-3 py-1 text-xs font-semibold",
            option === props.selected ? selectedClass : "border-border bg-surface text-muted hover:bg-surface-2",
          )}
        >
          {option ?? props.all}
        </a>
      ))}
    </nav>
  );
}

export function ShowingFilters(props: { choices: FilterChoices; keep: PageQuery }) {
  const ui = copy.ui.theatres;
  const { formats, languages, selected } = props.choices;
  if (formats.length < 2 && languages.length < 2) return null;
  const hrefOf = (change: PageQuery): string => `?${queryString({ ...props.keep, ...selected, ...change })}`;
  return (
    <div class="mb-4 flex flex-wrap gap-x-6 gap-y-2">
      <FilterLinks label={ui.formatsLabel} all={ui.allFormats} options={formats} selected={selected.format} hrefOf={(format) => hrefOf({ format })} />
      <FilterLinks label={ui.languagesLabel} all={ui.allLanguages} options={languages} selected={selected.lang} hrefOf={(lang) => hrefOf({ lang })} />
    </div>
  );
}

interface ShowingRowProps {
  href: string;
  previewUrl: string;
  showing: Showing;
  version?: string | undefined;
  analysis?: SeatAnalysis | null | undefined;
  price?: string | null;
  started?: boolean;
}

function SeatCount(props: { analysis: SeatAnalysis }) {
  const ui = copy.ui.theatres;
  const { free, freeInZone } = props.analysis;
  return (
    <>
      <span>{ui.free(free)}</span>
      <span class={freeInZone > 0 ? "font-semibold text-gold" : "text-muted"}>{ui.freeGood(freeInZone)}</span>
    </>
  );
}

export function ShowingRow(props: ShowingRowProps) {
  const ui = copy.ui.theatres;
  const { showing, analysis } = props;
  const label = (
    <>
      <span class={cx(displayClass, "tabular-nums", props.started && "text-muted")}>{showing.time}</span>
      <Badge tone={props.started ? "muted" : "neutral"}>{showing.formatGroup}</Badge>
      {[showing.language, showing.room, props.version].map((text) => (text ? <span class="text-sm text-muted">{text}</span> : null))}
      {props.price || analysis !== undefined ? (
        <span class="flex flex-wrap items-center gap-x-3 text-sm max-sm:basis-full sm:ml-auto">
          {props.price ? <span>{props.price}</span> : null}
          {analysis === null ? <span class="text-muted">{ui.hallUnavailable}</span> : null}
          {analysis ? <SeatCount analysis={analysis} /> : null}
        </span>
      ) : null}
    </>
  );
  if (showing.delisted) return <li class="flex flex-wrap items-center gap-x-3 py-1.5">{label}</li>;
  return (
    <li data-preview-row class="flex flex-wrap items-center gap-x-3">
      <a href={props.href} class={rowLinkClass}>
        {label}
      </a>
      {analysis === null ? null : <PreviewButton url={props.previewUrl} label={ui.preview} title={ui.previewTitle} />}
      <PreviewPanel />
    </li>
  );
}

export function StartedShowings(props: { count: number; open: boolean; children: Child }) {
  return (
    <details open={props.open} class={cx("mt-4 px-4", tileClass)}>
      <summary class="cursor-pointer py-3 text-sm font-semibold text-muted">{copy.ui.theatres.started(props.count)}</summary>
      <Rows class="border-t border-border">{props.children}</Rows>
    </details>
  );
}

function HallDrawing(props: { view: HallView; theme: ThemeName; scroll: boolean }) {
  const { hall, occupancy, analysis, rule, tiers } = props.view;
  const options: HallRenderOptions = { title: "", subtitle: "", labels: copy.hall.labels, formatTier, tiers, compact: true, theme: props.theme };
  return (
    <>
      <div class={cx("hall-drawing", props.scroll && "hall-scroll")}>{raw(renderHallSvg(hall, occupancy, analysis, rule, options))}</div>
      <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        {hallLegend(hall, occupancy, analysis, rule, options).map((item) => (
          <li class="flex items-center gap-1.5">
            {raw(item.swatch)}
            {item.text}
          </li>
        ))}
      </ul>
    </>
  );
}

export function HallPair(props: { view: HallView; scroll?: boolean }) {
  const scroll = props.scroll !== false;
  return (
    <>
      <div class="hall-svg dark:hidden">
        <HallDrawing view={props.view} theme="light" scroll={scroll} />
      </div>
      <div class="hall-svg hidden dark:block">
        <HallDrawing view={props.view} theme="dark" scroll={scroll} />
      </div>
    </>
  );
}

export function HallPreview(props: { view: HallView; prices: string[] }) {
  const best = props.view.analysis.best.map(formatGroup);
  return (
    <div class="mb-3 rounded-lg border border-border bg-background p-3">
      <p class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <SeatCount analysis={props.view.analysis} />
        {props.prices.map((price) => (
          <span class="text-muted">{price}</span>
        ))}
      </p>
      <HallPair view={props.view} scroll={false} />
      {best.length > 0 ? (
        <p class="mt-2 flex flex-wrap gap-1.5">
          {best.map((group) => (
            <Badge tone="gold">{group}</Badge>
          ))}
        </p>
      ) : null}
    </div>
  );
}

export function TrendSection(props: { points: HistoryPoint[] }) {
  const ui = copy.ui.performance;
  if (props.points.length < 2) {
    return (
      <Card title={ui.trendTitle}>
        <p class="text-sm text-muted">{ui.trendWaiting}</p>
      </Card>
    );
  }
  const times = props.points.map((point) => point.t);
  const svg = renderTrendSvg(props.points, {
    width: TREND_WIDTH,
    height: TREND_HEIGHT,
    labels: { free: ui.legendFree, freeGood: ui.legendGood, time: formatDayTime },
    dayMarks: romeMidnightsBetween(Math.min(...times), Math.max(...times)).map((t) => ({ t, label: formatDayOf(t) })),
  });
  return (
    <Card title={ui.trendTitle}>
      <div data-trend>
        <ul class="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <li class="flex items-center gap-2">
            <span class="chart-swatch-1 inline-block size-3 rounded-full"></span>
            {ui.legendFree}
          </li>
          <li class="flex items-center gap-2">
            <span class="chart-swatch-2 inline-block size-3 rounded-full"></span>
            {ui.legendGood}
          </li>
        </ul>
        <div class="[&_svg]:h-auto [&_svg]:w-full">{raw(svg)}</div>
        <p hidden role="status" data-trend-tooltip data-free-label={ui.legendFree} data-good-label={ui.legendGood} class="mt-2 text-sm"></p>
        <details class="mt-3">
          <summary class="cursor-pointer text-sm text-muted">{ui.tableSummary}</summary>
          <table class="mt-2 w-full text-left text-sm">
            <thead>
              <tr class="text-muted">
                <th class="py-1 pr-4 font-semibold">{ui.columnTime}</th>
                <th class="py-1 pr-4 font-semibold">{ui.legendFree}</th>
                <th class="py-1 font-semibold">{ui.legendGood}</th>
              </tr>
            </thead>
            <tbody>
              {props.points.map((point) => (
                <tr>
                  <td class="py-1 pr-4">{formatDayTime(point.t)}</td>
                  <td class="py-1 pr-4">{point.free}</td>
                  <td class="py-1">{point.freeGood}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </Card>
  );
}
