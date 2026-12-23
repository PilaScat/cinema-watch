import { raw } from "hono/html";
import { romeMidnightsBetween } from "../../dates.js";
import type { HistoryPoint } from "../../history.js";
import { renderTrendSvg } from "../../chart-svg.js";
import type { SeatAnalysis, Showing, Theatre } from "../../types.js";
import { ActionForm, Badge, Button, Card, cx, displayClass, Icon, linkTileClass, PreviewButton, PreviewPanel, SectionTitle, tileClass } from "../components.js";
import type { FilterChoices } from "./filters.js";
import { queryString, withQuery, type PageQuery } from "./navigation.js";
import { copy, formatDayOf, formatDayTime, formatKm } from "../i18n.js";

const TREND_WIDTH = 640;
const TREND_HEIGHT = 240;

function kmLabel(city: string, km: number | null | undefined): string {
  return km === null || km === undefined ? city : [city, formatKm(km)].filter((part) => part !== "").join(" · ");
}

function FavouriteToggle(props: { slug: string; favourite: boolean; keep: PageQuery }) {
  const ui = copy.ui.theatres;
  const { slug, favourite, keep } = props;
  return (
    <ActionForm action={withQuery(`/theatres/${slug}/${favourite ? "unfavourite" : "favourite"}`, keep)} class="shrink-0 pt-3 pr-3">
      <Button label={favourite ? ui.removeFavourite : ui.addFavourite} icon="star" size="icon" variant="ghost" iconClass={favourite ? "fill-current text-gold" : "text-muted"} />
    </ActionForm>
  );
}

export interface TheatreListing {
  distances?: Map<string, number | null> | undefined;
  keep: PageQuery;
}

export function TheatreGroup(props: TheatreListing & { region: string; theatres: Theatre[]; favourite?: boolean }) {
  const ui = copy.ui.theatres;
  return (
    <section class="mb-8">
      <SectionTitle>{props.region}</SectionTitle>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {props.theatres.map((theatre) => (
          <div class={cx("flex items-start", linkTileClass)}>
            <a href={`/theatres/${theatre.slug}`} class="block min-w-0 flex-1 self-stretch py-4 pr-2 pl-4">
              <div class="flex items-start justify-between gap-2">
                <span class="font-semibold">{theatre.name}</span>
                <span class="flex shrink-0 gap-1.5">
                  {theatre.isLuxe ? <Badge tone="gold">{ui.luxe}</Badge> : null}
                  <Badge tone="muted">{ui.chains[theatre.chain]}</Badge>
                </span>
              </div>
              <p class="mt-1 flex items-center gap-1 text-sm text-muted">
                <Icon name="mapPin" />
                {kmLabel(theatre.city, props.distances?.get(theatre.slug))}
              </p>
              <div class="mt-3 flex flex-wrap gap-1.5">
                {theatre.screens.map((screen) => (
                  <Badge>{screen}</Badge>
                ))}
              </div>
            </a>
            <FavouriteToggle slug={theatre.slug} favourite={props.favourite === true} keep={props.keep} />
          </div>
        ))}
      </div>
    </section>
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
    <nav aria-label={copy.ui.theatres.daysLabel} class="mb-4 flex flex-wrap gap-2">
      {props.days.map((item) => (
        <a
          href={`?${queryString({ day: item.day, ...props.keep })}`}
          aria-current={item.day === props.selected ? "page" : undefined}
          class={cx(
            "rounded-lg border px-3 py-2 text-sm font-semibold",
            item.day === props.selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:bg-surface-2",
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
            option === props.selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-muted hover:bg-surface-2",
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

function ShowingSeats(props: ShowingRowProps) {
  const ui = copy.ui.theatres;
  const { analysis } = props;
  if (props.showing.delisted) return null;
  if (analysis === null) return <span class="text-muted">{ui.hallUnavailable}</span>;
  if (analysis === undefined) return <PreviewButton url={props.previewUrl} label={ui.openHall} title={ui.previewTitle} class="text-muted" />;
  return (
    <>
      <span>{ui.free(analysis.free)}</span>
      <PreviewButton
        url={props.previewUrl}
        label={ui.freeGood(analysis.freeInZone)}
        title={ui.previewTitle}
        class={analysis.freeInZone > 0 ? "font-semibold text-gold" : "text-muted"}
      />
    </>
  );
}

export function ShowingRow(props: ShowingRowProps) {
  const { showing } = props;
  const labelClass = "flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1";
  const label = (
    <>
      <span class={cx(displayClass, props.started && "text-muted")}>{showing.time}</span>
      <Badge tone={props.started ? "muted" : "neutral"}>{showing.formatGroup}</Badge>
      {showing.language ? <span class="text-sm text-muted">{showing.language}</span> : null}
      <span class="text-sm text-muted">{showing.room}</span>
      {props.version ? <span class="text-sm text-muted">{props.version}</span> : null}
    </>
  );
  return (
    <div data-preview-row class={cx("flex flex-wrap items-center gap-x-4 gap-y-1 px-4", showing.delisted ? cx("py-1.5", tileClass) : cx("py-3", linkTileClass))}>
      {showing.delisted ? (
        <div class={labelClass}>{label}</div>
      ) : (
        <a href={props.href} class={cx("basis-full sm:basis-0", labelClass)}>
          {label}
        </a>
      )}
      <span class="flex flex-wrap items-center gap-x-4 text-sm">
        {props.started ? <span class="text-muted">{copy.ui.theatres.started}</span> : null}
        {props.price ? <span>{props.price}</span> : null}
        <ShowingSeats {...props} />
      </span>
      <PreviewPanel />
    </div>
  );
}

export function HallPreview(props: { dark: string; light: string; analysis: SeatAnalysis; best: string[]; prices: string[] }) {
  const ui = copy.ui.theatres;
  return (
    <div class="mt-3 rounded-lg border border-border bg-background p-3">
      <p class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>{ui.free(props.analysis.free)}</span>
        <span class={props.analysis.freeInZone > 0 ? "font-semibold text-gold" : "text-muted"}>{ui.freeGood(props.analysis.freeInZone)}</span>
        {props.prices.map((price) => (
          <span class="text-muted">{price}</span>
        ))}
      </p>
      <HallPair dark={props.dark} light={props.light} />
      {props.best.length > 0 ? (
        <p class="mt-2 flex flex-wrap gap-1.5">
          {props.best.map((group) => (
            <Badge tone="gold">{group}</Badge>
          ))}
        </p>
      ) : null}
    </div>
  );
}

export function HallPair(props: { dark: string; light: string }) {
  return (
    <>
      <div class="hall-svg dark:hidden">{raw(props.light)}</div>
      <div class="hall-svg hidden dark:block">{raw(props.dark)}</div>
    </>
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
