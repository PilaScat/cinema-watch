import type { Hunt, HuntState, ShowingSnapshot } from "../../model.js";
import { ActionForm, Badge, Button, Card, LinkButton, PreviewButton, PreviewPanel, Rows, rowLinkClass } from "../components.js";
import { copy, formatDay, localized } from "../i18n.js";
import { withQuery } from "./navigation.js";

const ui = localized((all) => all.ui.hunts);
const common = localized((all) => all.ui.common);

function ShowingSeats(props: { seats: ShowingSnapshot["seats"] }) {
  if (props.seats === null) return <span class="text-muted">{ui.showing.unknown}</span>;
  return <span class={props.seats.ok ? "font-semibold text-gold" : "text-muted"}>{ui.showing.free(props.seats.freeInZone)}</span>;
}

function ShowingRow(props: { hunt: Hunt; showing: ShowingSnapshot; theatreNames: Record<string, string> }) {
  const { hunt, showing } = props;
  const place = [hunt.theatres.length > 1 ? (props.theatreNames[showing.theatreSlug] ?? showing.theatreSlug) : "", showing.screenName ?? showing.room].filter((part) => part !== "").join(" · ");
  return (
    <li data-preview-row class="flex flex-wrap items-center gap-x-3 text-sm">
      <a href={withQuery(`/showings/${showing.key}`, { hunt: hunt.id, movie: showing.movieSlug, theatre: showing.theatreSlug, from: `/hunts/${hunt.id}#showings` })} class={rowLinkClass}>
        <span class="font-semibold tabular-nums">{showing.time}</span>
        <span class="text-muted">{place}</span>
        <span class="ml-auto">
          <ShowingSeats seats={showing.seats} />
        </span>
      </a>
      {showing.seats === null ? null : (
        <PreviewButton url={withQuery(`/showings/${showing.key}/preview`, { hunt: hunt.id, theatre: showing.theatreSlug })} label={copy.ui.theatres.preview} title={copy.ui.theatres.previewTitle} />
      )}
      <PreviewPanel />
    </li>
  );
}

export function ShowingsCard(props: { hunt: Hunt; state: HuntState | undefined; theatreNames: Record<string, string> }) {
  const showings = Object.values(props.state?.showings ?? {}).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const days = Map.groupBy(showings, (showing) => showing.day);
  return (
    <Card id="showings" title={ui.sections.showings}>
      {showings.length === 0 ? (
        <p class="text-sm text-muted">{ui.empty.showings}</p>
      ) : (
        <div class="flex flex-col gap-4">
          {[...days].map(([day, ofDay]) => (
            <section>
              <h3 class="border-b border-border pb-2 text-sm font-semibold">{formatDay(day)}</h3>
              <Rows>
                {ofDay.map((showing) => (
                  <ShowingRow hunt={props.hunt} showing={showing} theatreNames={props.theatreNames} />
                ))}
              </Rows>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}

export function PendingCard(props: { hunt: Hunt; state: HuntState | undefined }) {
  const pending = props.state?.pendingMovieSlugs ?? [];
  if (pending.length === 0) return null;
  return (
    <Card title={ui.sections.pending}>
      <Rows>
        {pending.map((slug) => (
          <li class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span class="min-w-0 font-semibold">{slug}</span>
            <ActionForm action={`/hunts/${props.hunt.id}/confirm`}>
              <input type="hidden" name="slug" value={slug} />
              <Button label={ui.actions.confirm} icon="check" size="sm" />
            </ActionForm>
          </li>
        ))}
      </Rows>
    </Card>
  );
}

interface HallRow {
  key: string;
  room: string;
  showingKey: string | null;
  zone: Hunt["hallZones"][string] | null;
}

function hallRows(hunt: Hunt, state: HuntState | undefined): HallRow[] {
  const rows = new Map<string, HallRow>(Object.entries(hunt.hallZones).map(([key, zone]) => [key, { key, room: key, showingKey: null, zone }]));
  for (const showing of Object.values(state?.showings ?? {})) {
    const key = showing.hallKey;
    if (key === null || (rows.get(key)?.showingKey ?? null) !== null) continue;
    rows.set(key, { key, room: showing.screenName ?? showing.room, showingKey: showing.key, zone: rows.get(key)?.zone ?? null });
  }
  return [...rows.values()].sort((a, b) => a.room.localeCompare(b.room, "it", { numeric: true }));
}

export function HallZonesCard(props: { hunt: Hunt; state: HuntState | undefined }) {
  const { hunt } = props;
  const rows = hallRows(hunt, props.state);
  if (rows.length === 0) return null;
  const toReconfirm = props.state?.hallsToReconfirm ?? [];
  return (
    <Card title={ui.sections.halls}>
      <Rows>
        {rows.map(({ key, room, showingKey, zone }) => (
          <li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 text-sm">
            <span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span class="font-semibold">{room}</span>
              <span class="text-muted">{zone === null ? ui.zoneOfHunt : ui.zonePage.zoneSummary(zone.rows.join(", "), zone.seatFrom, zone.seatTo)}</span>
              {toReconfirm.includes(key) ? <Badge tone="danger">{ui.hallChanged}</Badge> : null}
            </span>
            <span class="flex items-center gap-2">
              {showingKey === null ? null : (
                <LinkButton href={withQuery(`/hunts/${hunt.id}/zone`, { performance: showingKey })} label={zone === null ? ui.actions.setZone : common.actions.edit} icon="armchair" size="sm" variant="outline" />
              )}
              {zone === null ? null : (
                <ActionForm action={`/hunts/${hunt.id}/zones/${key}/delete`}>
                  <Button label={common.actions.delete} icon="trash2" size="sm" variant="danger" confirm={common.actions.confirmDelete} />
                </ActionForm>
              )}
            </span>
          </li>
        ))}
      </Rows>
    </Card>
  );
}
