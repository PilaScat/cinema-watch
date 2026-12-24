import { ISO_DAY } from "../../keys.js";
import type { Hunt, NotifyFlags, Settings } from "../../model.js";
import type { Theatre } from "../../types.js";
import { Button, Card, Disclosure, Field, inputClass, Notice, Pill, Pills, SaveBar } from "../components.js";
import type { DestinationView } from "../../destinations.js";
import { changedDestinations, destinationChangeOf, destinationErrors, DestinationFields, NO_CHANGE, type DestinationChange } from "./destinations.js";
import {
  bodyText,
  bodyValues,
  FormGrid,
  Group,
  nullableNumber,
  numberOf,
  optionalText,
  splitList,
  TextField,
  zoneFromValues,
  zoneValuesFromBody,
  zoneValuesOf,
  ZoneFields,
  type FieldErrors,
  type FormBody,
  type ZoneValues,
} from "./forms.js";
import { MAX_MOVIE_THEATRES, type ListedMovie } from "./movies.js";
import { TheatrePicker } from "./theatre-picker.js";
import { localized } from "../i18n.js";

const ui = localized((all) => all.ui.hunts);
const NOTIFY_KEYS: Array<keyof NotifyFlags> = ["newShowings", "seatsFreed", "lastSeats", "cancelled", "moved", "movieAppeared", "digest"];
const DEFAULT_DAYS = "30";

export interface HuntValues {
  name: string;
  theatres: string[];
  theatreText: string;
  movieKind: "listed" | "slug" | "title";
  movieListed: string;
  movieSlugs: string;
  movieWords: string;
  formats: string[];
  windowKind: "fixed" | "next";
  windowFrom: string;
  windowTo: string;
  windowDays: string;
  timeFrom: string;
  timeTo: string;
  weekdays: string[];
  dayTimes: Record<string, { from: string; to: string }>;
  languages: string;
  together: string;
  zone: ZoneValues;
  interval: string;
  threshold: string;
  notify: string[];
  destinations: DestinationChange;
}

const WEEKDAY_KEYS = ["1", "2", "3", "4", "5", "6", "7"];

function splitWords(text: string): string[] {
  return text.split(/[\s,]+/).filter((word) => word !== "");
}

export function valuesOfHunt(hunt: Hunt): HuntValues {
  return {
    name: hunt.name,
    theatres: hunt.theatres,
    theatreText: "",
    movieKind: hunt.movie.kind,
    movieListed: "",
    movieSlugs: hunt.movie.kind === "slug" ? hunt.movie.slugs.join(", ") : "",
    movieWords: hunt.movie.kind === "title" ? hunt.movie.words.join(" ") : "",
    formats: hunt.formats,
    windowKind: hunt.window.kind,
    windowFrom: hunt.window.kind === "fixed" ? hunt.window.from : "",
    windowTo: hunt.window.kind === "fixed" ? hunt.window.to : "",
    windowDays: hunt.window.kind === "next" ? String(hunt.window.days) : DEFAULT_DAYS,
    timeFrom: hunt.timeFrom ?? "",
    timeTo: hunt.timeTo ?? "",
    weekdays: (hunt.weekdays ?? []).map(String),
    dayTimes: Object.fromEntries(WEEKDAY_KEYS.map((day) => [day, { from: hunt.dayTimes[day]?.from ?? "", to: hunt.dayTimes[day]?.to ?? "" }])),
    languages: (hunt.languages ?? []).join(", "),
    together: String(hunt.together),
    zone: zoneValuesOf(hunt.zone),
    interval: hunt.intervalMinutes === null ? "" : String(hunt.intervalMinutes),
    threshold: String(hunt.lastSeatsThreshold),
    notify: NOTIFY_KEYS.filter((key) => hunt.notify[key]),
    destinations: NO_CHANGE,
  };
}

function movieKindOf(text: string): HuntValues["movieKind"] {
  if (text === "slug" || text === "title") return text;
  return "listed";
}

export function preferListed(values: HuntValues, movies: ListedMovie[] | null): HuntValues {
  if (values.movieKind !== "slug") return values;
  const slugs = splitWords(values.movieSlugs);
  if (slugs.length === 0) return { ...values, movieKind: "listed" };
  const [slug] = slugs;
  if (slugs.length === 1 && movies?.some((movie) => movie.slug === slug)) return { ...values, movieKind: "listed", movieListed: slug ?? "", movieSlugs: "" };
  return values;
}

export function valuesOfBody(body: FormBody): HuntValues {
  return {
    name: bodyText(body, "name"),
    theatres: bodyValues(body, "theatre"),
    theatreText: bodyText(body, "theatreText"),
    movieKind: movieKindOf(bodyText(body, "movieKind")),
    movieListed: bodyText(body, "movieListed"),
    movieSlugs: bodyText(body, "movieSlugs"),
    movieWords: bodyText(body, "movieWords"),
    formats: bodyValues(body, "format"),
    windowKind: bodyText(body, "windowKind") === "fixed" ? "fixed" : "next",
    windowFrom: bodyText(body, "windowFrom"),
    windowTo: bodyText(body, "windowTo"),
    windowDays: bodyText(body, "windowDays"),
    timeFrom: bodyText(body, "timeFrom"),
    timeTo: bodyText(body, "timeTo"),
    weekdays: bodyValues(body, "weekday"),
    dayTimes: Object.fromEntries(WEEKDAY_KEYS.map((day) => [day, { from: bodyText(body, `dayFrom${day}`), to: bodyText(body, `dayTo${day}`) }])),
    languages: bodyText(body, "languages"),
    together: bodyText(body, "together"),
    zone: zoneValuesFromBody(body, "zone"),
    interval: bodyText(body, "interval"),
    threshold: bodyText(body, "threshold"),
    notify: bodyValues(body, "notify"),
    destinations: destinationChangeOf(body),
  };
}

export function valuesOfQuery(base: Hunt, query: Record<string, string | undefined>): HuntValues {
  const values = valuesOfHunt(base);
  const from = query["from"] ?? "";
  const to = query["to"] ?? "";
  return {
    ...values,
    theatres: query["theatre"] ? [query["theatre"]] : values.theatres,
    movieSlugs: query["movie"] ?? values.movieSlugs,
    formats: query["format"] ? [query["format"]] : values.formats,
    ...(ISO_DAY.test(from) && ISO_DAY.test(to) ? { windowKind: "fixed" as const, windowFrom: from, windowTo: to } : {}),
  };
}

export function huntOfValues(values: HuntValues, base: Hunt): Hunt {
  const notify = Object.fromEntries(NOTIFY_KEYS.map((key) => [key, values.notify.includes(key)])) as unknown as NotifyFlags;
  const languages = splitList(values.languages);
  return {
    ...base,
    name: values.name,
    theatres: [...values.theatres, ...splitList(values.theatreText)],
    movie:
      values.movieKind === "listed"
        ? { kind: "slug", slugs: splitWords(values.movieListed) }
        : values.movieKind === "slug"
          ? { kind: "slug", slugs: splitWords(values.movieSlugs) }
          : { kind: "title", words: splitWords(values.movieWords), confirmedSlugs: base.movie.kind === "title" ? base.movie.confirmedSlugs : [] },
    formats: values.formats,
    window:
      values.windowKind === "fixed"
        ? { kind: "fixed", from: values.windowFrom, to: values.windowTo }
        : { kind: "next", days: numberOf(values.windowDays) },
    timeFrom: optionalText(values.timeFrom),
    timeTo: optionalText(values.timeTo),
    weekdays: values.weekdays.length > 0 ? values.weekdays.map(Number) : null,
    dayTimes: Object.fromEntries(
      Object.entries(values.dayTimes)
        .filter(([, range]) => range.from !== "" || range.to !== "")
        .map(([day, range]) => [day, { from: optionalText(range.from), to: optionalText(range.to) }]),
    ),
    languages: languages.length > 0 ? languages : null,
    zone: zoneFromValues(values.zone, base.zone),
    together: numberOf(values.together),
    intervalMinutes: nullableNumber(values.interval),
    lastSeatsThreshold: numberOf(values.threshold),
    notify,
    extraNotifications: changedDestinations(base.extraNotifications, values.destinations),
  };
}

const HUNT_FIELDS: Record<string, string> = {
  name: "name",
  theatres: "theatres",
  movie: "movie",
  formats: "formats",
  timeFrom: "timeFrom",
  timeTo: "timeTo",
  weekdays: "weekdays",
  dayTimes: "dayTimes",
  languages: "languages",
  zone: "zone",
  together: "together",
  intervalMinutes: "interval",
  lastSeatsThreshold: "threshold",
  extraNotifications: "destinations",
};

export function huntFieldOf(rest: string): string | null {
  if (rest.startsWith("window.from")) return "windowFrom";
  if (rest.startsWith("window.to")) return "windowTo";
  if (rest.startsWith("window.days")) return "windowDays";
  if (rest.startsWith("window")) return "windowKind";
  return HUNT_FIELDS[rest.split(/[.[]/)[0] ?? ""] ?? null;
}

export function ErrorList(props: { errors: string[] }) {
  if (props.errors.length === 0) return null;
  return (
    <Notice tone="danger">
      <ul>
        {props.errors.map((error) => (
          <li>{error}</li>
        ))}
      </ul>
    </Notice>
  );
}

function movieOptions(values: HuntValues, movies: ListedMovie[] | null): Array<{ value: string; label: string }> {
  if (values.theatres.length === 0) return [{ value: "", label: ui.fields.movieListedNoTheatres }];
  if (movies === null) return [{ value: "", label: ui.fields.movieListedError }];
  const listed = movies.map((movie) => ({ value: movie.slug, label: movie.label }));
  const kept = values.movieListed !== "" && !movies.some((movie) => movie.slug === values.movieListed) ? [{ value: values.movieListed, label: values.movieListed }] : [];
  if (listed.length === 0 && kept.length === 0) return [{ value: "", label: ui.fields.movieListedNone }];
  return [{ value: "", label: ui.fields.movieListedPick }, ...listed, ...kept];
}

function MovieSelect(props: { values: HuntValues; movies: ListedMovie[] | null; error: string | undefined }) {
  return (
    <Field label={ui.fields.movieListed} for="movieListed" error={props.error}>
      <select
        id="movieListed"
        name="movieListed"
        aria-invalid={props.error ? "true" : undefined}
        class={inputClass}
        data-movie-picker
        data-max={String(MAX_MOVIE_THEATRES)}
        data-text-pick={ui.fields.movieListedPick}
        data-text-no-theatres={ui.fields.movieListedNoTheatres}
        data-text-none={ui.fields.movieListedNone}
        data-text-error={ui.fields.movieListedError}
      >
        {movieOptions(props.values, props.movies).map((option) => (
          <option value={option.value} selected={option.value !== "" && option.value === props.values.movieListed}>
            {option.label}
          </option>
        ))}
      </select>
      <p data-movie-limit hidden={props.values.theatres.length <= MAX_MOVIE_THEATRES} class="text-xs text-muted">
        {ui.fields.movieListedLimit(MAX_MOVIE_THEATRES)}
      </p>
    </Field>
  );
}

function MovieFields(props: { values: HuntValues; movies: ListedMovie[] | null; errors: FieldErrors["fields"] }) {
  const { values, errors } = props;
  const formats = [...ui.formats, ...values.formats.filter((format) => !ui.formats.some((known) => known === format))];
  const kindOf = (kind: HuntValues["movieKind"]) => <Pill type="radio" name="movieKind" value={kind} label={ui.movieKinds[kind]} checked={values.movieKind === kind} />;
  const errorOf = (kind: HuntValues["movieKind"]): string | undefined => (values.movieKind === kind ? errors["movie"] : undefined);
  return (
    <div class="group/film flex flex-col gap-4">
      <Group legend={ui.fields.movieKind} hiddenLegend>
        <Pills>
          {kindOf("listed")}
          {kindOf("slug")}
          {kindOf("title")}
        </Pills>
      </Group>
      <div class="hidden group-has-[input[value=listed]:checked]/film:block">
        <MovieSelect values={values} movies={props.movies} error={errorOf("listed")} />
      </div>
      <div class="hidden group-has-[input[value=slug]:checked]/film:block">
        <TextField name="movieSlugs" label={ui.fields.movieSlug} value={values.movieSlugs} hint={ui.fields.movieSlugHint} error={errorOf("slug")} />
      </div>
      <div class="hidden group-has-[input[value=title]:checked]/film:block">
        <TextField name="movieWords" label={ui.fields.movieTitle} value={values.movieWords} hint={ui.fields.movieTitleHint} error={errorOf("title")} />
      </div>
      <Group legend={ui.fields.formats} hint={ui.fields.formatsHint} error={errors["formats"]}>
        <Pills>
          {formats.map((format) => (
            <Pill type="checkbox" name="format" value={format} label={format} checked={values.formats.includes(format)} />
          ))}
        </Pills>
      </Group>
    </div>
  );
}

function DayTimes(props: { values: HuntValues; error: string | undefined }) {
  const days = ui.weekdays.map((label, index) => ({ label, day: String(index + 1), range: props.values.dayTimes[String(index + 1)] ?? { from: "", to: "" } }));
  const chosen = days.filter(({ range }) => range.from !== "" || range.to !== "").map(({ label }) => label);
  return (
    <Disclosure title={ui.fields.dayTimes} value={chosen.length > 0 ? chosen.join(", ") : ui.current.noDayTimes} open={props.error !== undefined}>
      <Group legend={ui.fields.dayTimes} hiddenLegend hint={ui.fields.dayTimesHint} error={props.error}>
        <div class="flex max-w-md flex-col gap-2">
          {days.map(({ label, day, range }) => (
            <div class="grid grid-cols-[3rem_1fr_1fr] items-end gap-3">
              <span class="pb-2 text-sm font-semibold">{label}</span>
              <TextField name={`dayFrom${day}`} label={ui.fields.timeFrom} value={range.from} type="time" />
              <TextField name={`dayTo${day}`} label={ui.fields.timeTo} value={range.to} type="time" />
            </div>
          ))}
        </div>
      </Group>
    </Disclosure>
  );
}

function WhenFields(props: { values: HuntValues; errors: FieldErrors["fields"] }) {
  const { values, errors } = props;
  return (
    <div class="group/when flex flex-col gap-4">
      <Group legend={ui.fields.windowKind} hiddenLegend error={errors["windowKind"]}>
        <Pills>
          <Pill type="radio" name="windowKind" value="next" label={ui.windowKinds.next} checked={values.windowKind === "next"} />
          <Pill type="radio" name="windowKind" value="fixed" label={ui.windowKinds.fixed} checked={values.windowKind === "fixed"} />
        </Pills>
      </Group>
      <div class="hidden group-has-[input[value=next]:checked]/when:block">
        <FormGrid>
          <TextField name="windowDays" label={ui.fields.windowDays} value={values.windowDays} type="number" error={errors["windowDays"]} />
        </FormGrid>
      </div>
      <div class="hidden group-has-[input[value=fixed]:checked]/when:block">
        <div class="grid grid-cols-2 gap-4">
          <TextField name="windowFrom" label={ui.fields.windowFrom} value={values.windowFrom} type="date" error={errors["windowFrom"]} />
          <TextField name="windowTo" label={ui.fields.windowTo} value={values.windowTo} type="date" error={errors["windowTo"]} />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-4">
        <TextField name="timeFrom" label={ui.fields.timeFrom} value={values.timeFrom} type="time" error={errors["timeFrom"]} />
        <TextField name="timeTo" label={ui.fields.timeTo} value={values.timeTo} type="time" error={errors["timeTo"]} />
      </div>
      <Group legend={ui.fields.weekdays} hint={ui.fields.weekdaysHint} error={errors["weekdays"]}>
        <Pills>
          {ui.weekdays.map((label, index) => (
            <Pill type="checkbox" name="weekday" value={String(index + 1)} label={label} checked={values.weekdays.includes(String(index + 1))} />
          ))}
        </Pills>
      </Group>
      <div class="-mb-4">
        <DayTimes values={values} error={errors["dayTimes"]} />
        <Disclosure title={ui.fields.languages} value={values.languages === "" ? ui.current.allLanguages : values.languages} open={errors["languages"] !== undefined}>
          <TextField name="languages" label={ui.fields.languages} value={values.languages} hint={ui.fields.languagesHint} error={errors["languages"]} />
        </Disclosure>
      </div>
    </div>
  );
}

function zoneText(zone: ZoneValues, kept: string | undefined): string {
  return zone.from === "" && zone.to === "" && zone.center === "" ? (kept ?? "") : ui.current.zone(zone.from, zone.to, zone.center);
}

export function HuntFormBody(props: {
  values: HuntValues;
  errors: FieldErrors;
  theatres: Theatre[] | null;
  settings: Settings;
  movies: ListedMovie[] | null;
  savedDestinations: DestinationView[];
  zoneKept: string | undefined;
  action: string;
  restore: boolean;
}) {
  const { values, settings } = props;
  const errors = props.errors.fields;
  const openDestinations = errors["destinations"] !== undefined || Object.keys(destinationErrors(values.destinations)).length > 0 || props.savedDestinations.some((view) => view.problem !== null);
  return (
    <form method="post" action={props.action} class="flex flex-col gap-4">
      {props.restore ? <input type="hidden" name="restore" value="1" /> : null}
      <Card title={ui.sections.theatres}>
        <TheatrePicker theatres={props.theatres} chosen={values.theatres} typed={values.theatreText} error={errors["theatres"]} settings={settings} />
      </Card>
      <Card title={ui.sections.movie}>
        <MovieFields values={values} movies={props.movies} errors={errors} />
      </Card>
      <Card title={ui.sections.when}>
        <WhenFields values={values} errors={errors} />
      </Card>
      <Card title={ui.sections.seats}>
        <FormGrid>
          <TextField name="together" label={ui.fields.together} value={values.together} type="number" min={1} max={10} error={errors["together"]} />
        </FormGrid>
        <div class="mt-4 -mb-4">
          <Disclosure title={ui.fields.zone} value={zoneText(values.zone, props.zoneKept)} open={errors["zone"] !== undefined}>
            <ZoneFields prefix="zone" values={values.zone} labels={{ from: ui.fields.zoneFrom, to: ui.fields.zoneTo, center: ui.fields.zoneCenter }} error={errors["zone"]} kept={props.zoneKept} />
          </Disclosure>
        </div>
      </Card>
      <Card title={ui.sections.alerts}>
        <Group legend={ui.fields.notify} hiddenLegend>
          <Pills>
            {NOTIFY_KEYS.map((key) => (
              <Pill type="checkbox" name="notify" value={key} label={ui.notify[key]} checked={values.notify.includes(key)} />
            ))}
          </Pills>
        </Group>
        <div class="mt-4 -mb-4">
          <Disclosure title={ui.fields.threshold} value={values.threshold} open={errors["threshold"] !== undefined}>
            <TextField name="threshold" label={ui.fields.threshold} value={values.threshold} type="number" min={0} error={errors["threshold"]} />
          </Disclosure>
          <Disclosure title={ui.fields.interval} value={values.interval === "" ? ui.current.defaultInterval(settings.defaultIntervalMinutes) : values.interval} open={errors["interval"] !== undefined}>
            <TextField name="interval" label={ui.fields.interval} value={values.interval} type="number" min={1} hint={ui.fields.intervalHint} error={errors["interval"]} />
          </Disclosure>
          <Disclosure title={ui.fields.destinations} value={props.savedDestinations.length === 0 ? ui.current.noDestinations : String(props.savedDestinations.length)} open={openDestinations}>
            <DestinationFields saved={props.savedDestinations} change={values.destinations} errors={errors} />
          </Disclosure>
        </div>
      </Card>
      <Card>
        <TextField name="name" label={ui.fields.name} value={values.name} hint={ui.fields.nameHint} error={errors["name"]} />
      </Card>
      <SaveBar>
        <Button label={ui.actions.save} icon="check" variant="primary" />
      </SaveBar>
    </form>
  );
}
