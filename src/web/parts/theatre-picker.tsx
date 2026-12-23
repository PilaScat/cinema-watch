import { byDistance, type TheatreDistance } from "../../distance.js";
import type { Settings } from "../../model.js";
import type { Theatre } from "../../types.js";
import { cx, Icon, inputClass } from "../components.js";
import { copy, formatKm, localized } from "../i18n.js";
import { Group, TextField } from "./forms.js";

const ui = localized((all) => all.ui.hunts);
const groupTitleClass = "cursor-pointer py-3 text-sm font-semibold";
const NEAR_IN_SIGHT = 5;

function boxId(slug: string): string {
  return `theatre-${slug}`;
}

function TheatreBox(props: { item: TheatreDistance; checked: boolean }) {
  const { theatre, km } = props.item;
  return (
    <label class="flex min-h-10 min-w-0 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-surface-2" data-theatre-row data-search={`${theatre.name} ${theatre.city}`}>
      <input id={boxId(theatre.slug)} type="checkbox" name="theatre" value={theatre.slug} checked={props.checked} data-name={theatre.name} class="size-4 shrink-0 accent-foreground" />
      <span class="min-w-0">
        {theatre.name}
        <span class="text-muted">{[theatre.city, km === null ? "" : formatKm(km)].filter((part) => part !== "").map((part) => ` · ${part}`)}</span>
      </span>
    </label>
  );
}

function TheatreChoices(props: { title: string; items: TheatreDistance[]; chosen: string[]; open: boolean }) {
  if (props.items.length === 0) return null;
  return (
    <details open={props.open} data-theatre-group class="border-t border-border">
      <summary class={groupTitleClass}>{`${props.title} (${props.items.length})`}</summary>
      <div class="grid gap-x-4 pb-3 sm:grid-cols-2">
        {props.items.map((item) => (
          <TheatreBox item={item} checked={props.chosen.includes(item.theatre.slug)} />
        ))}
      </div>
    </details>
  );
}

function byRegion(items: TheatreDistance[]): Array<[string, TheatreDistance[]]> {
  const groups = new Map<string, TheatreDistance[]>();
  for (const item of items) {
    const region = item.theatre.region ?? ui.unknownRegion;
    groups.set(region, [...(groups.get(region) ?? []), item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "it"))
    .map(([region, list]): [string, TheatreDistance[]] => [region, [...list].sort((a, b) => a.theatre.name.localeCompare(b.theatre.name, "it"))]);
}

function unlisted(slug: string): Theatre {
  return { slug, name: slug, city: "", province: null, region: null, isLuxe: false, screens: [], lat: null, lon: null, chain: "uci" };
}

const chipClass = "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full bg-foreground px-4 text-sm font-semibold text-background";

function ChosenTheatres(props: { theatres: Theatre[] }) {
  return (
    <>
      <div data-chosen-theatres aria-live="polite" class="flex flex-wrap gap-2 empty:hidden">
        {props.theatres.map((theatre) => (
          <label for={boxId(theatre.slug)} class={chipClass}>
            <span>{theatre.name}</span>
            <Icon name="x" />
          </label>
        ))}
      </div>
      <template data-chosen-theatre>
        <button type="button" class={cx(chipClass, "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}>
          <span></span>
          <Icon name="x" />
        </button>
      </template>
    </>
  );
}

export function TheatrePicker(props: { theatres: Theatre[] | null; chosen: string[]; typed: string; error: string | undefined; settings: Settings }) {
  if (props.theatres === null) {
    return <TextField name="theatreText" label={ui.fields.theatreText} value={[...props.chosen, props.typed].filter(Boolean).join(", ")} error={props.error} />;
  }
  const { home, radiusKm, favouriteTheatres } = props.settings;
  const known = new Set(props.theatres.map((theatre) => theatre.slug));
  const theatres = [...props.theatres, ...props.chosen.filter((slug) => slug !== "" && !known.has(slug)).map(unlisted)];
  const { near, far } = home === null ? { near: [], far: theatres.map((theatre): TheatreDistance => ({ theatre, km: null })) } : byDistance(theatres, home, radiusKm);
  const isFavourite = (item: TheatreDistance): boolean => favouriteTheatres.includes(item.theatre.slug);
  const favourites = [...near, ...far].filter(isFavourite);
  const around = near.filter((item) => !isFavourite(item));
  const others = far.filter((item) => !isFavourite(item));
  const chosen = theatres.filter((theatre) => props.chosen.includes(theatre.slug));
  return (
    <Group legend={ui.fields.theatres} hiddenLegend error={props.error}>
      <ChosenTheatres theatres={chosen} />
      <input type="search" data-theatre-filter data-needs-js placeholder={ui.fields.theatreFilter} aria-label={ui.fields.theatreFilter} autocomplete="off" class={inputClass} />
      <div data-theatre-list>
        <TheatreChoices title={copy.ui.theatres.favouritesTitle} items={favourites} chosen={props.chosen} open />
        <TheatreChoices title={ui.nearHome} items={around.slice(0, NEAR_IN_SIGHT)} chosen={props.chosen} open={favourites.length === 0} />
        <TheatreChoices title={copy.ui.theatres.nearTitle(radiusKm)} items={around.slice(NEAR_IN_SIGHT)} chosen={props.chosen} open={false} />
        {others.length === 0 ? null : (
          <details data-theatre-group class="border-t border-border">
            <summary class={groupTitleClass}>{`${ui.byRegion} (${others.length})`}</summary>
            <div class="pl-4">
              {byRegion(others).map(([region, items]) => (
                <TheatreChoices title={region} items={items} chosen={props.chosen} open={false} />
              ))}
            </div>
          </details>
        )}
      </div>
      <p hidden data-theatre-none class="text-sm text-muted">{copy.ui.theatres.empty}</p>
    </Group>
  );
}
