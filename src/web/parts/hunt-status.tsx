import type { Hunt, HuntState } from "../../model.js";
import { ActionForm, Badge, Button, Card, LinkButton, PreviewButton, PreviewPanel, Rows, TextLink } from "../components.js";
import { copy, formatDay, localized } from "../i18n.js";
import { RoundActions } from "./hunt-actions.js";

const ui = localized((all) => all.ui.hunts);
const common = localized((all) => all.ui.common);


export function StatusCards(props: { hunt: Hunt; state: HuntState | undefined; theatreNames: Record<string, string>; now: number }) {
  const { hunt } = props;
  const showings = Object.values(props.state?.showings ?? {}).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const pending = props.state?.pendingMovieSlugs ?? [];
  return (
    <>
      <Card
        id="showings"
        title={ui.sections.status}
        actions={
          <>
            <RoundActions hunt={hunt} state={props.state} now={props.now} muteSize="sm" />
            <ActionForm action={`/hunts/${hunt.id}/send`}>
              <Button label={ui.actions.send} icon="send" size="sm" variant="outline" />
            </ActionForm>
            {hunt.archivedAt === null ? (
              <ActionForm action={`/hunts/${hunt.id}/bought`}>
                <Button label={ui.actions.bought} icon="ticket" size="sm" variant="outline" confirm={ui.actions.confirmBought} />
              </ActionForm>
            ) : (
              <ActionForm action={`/hunts/${hunt.id}/restore`}>
                <Button label={ui.actions.restore} icon="refreshCw" size="sm" variant="outline" />
              </ActionForm>
            )}
            <ActionForm action={`/hunts/${hunt.id}/delete`}>
              <Button label={ui.actions.deleteHunt} icon="trash2" size="sm" variant="danger" confirm={common.actions.confirmDelete} />
            </ActionForm>
          </>
        }
      >
        {showings.length === 0 ? (
          <p class="text-sm text-muted">{ui.empty.showings}</p>
        ) : (
          <Rows>
            {showings.map((showing) => {
              const query = new URLSearchParams({ hunt: hunt.id, movie: showing.movieSlug, theatre: showing.theatreSlug, from: `/hunts/${hunt.id}#showings` });
              const free = showing.seats?.freeInZone;
              return (
                <li data-preview-row class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div class="min-w-0">
                    <span class="font-semibold">{`${formatDay(showing.day)} ${showing.time}`}</span>
                    <span class="text-muted">{` · ${props.theatreNames[showing.theatreSlug] ?? showing.theatreSlug} · ${showing.screenName ?? showing.room}`}</span>
                  </div>
                  <div class="flex items-center gap-3">
                    {free === undefined ? (
                      <Badge tone="muted">{ui.showing.unknown}</Badge>
                    ) : (
                      <PreviewButton
                        url={`/showings/${showing.key}/preview?${new URLSearchParams({ hunt: hunt.id, theatre: showing.theatreSlug }).toString()}`}
                        label={ui.showing.free(free)}
                        title={copy.ui.theatres.previewTitle}
                        class={showing.seats?.ok ? "font-semibold text-gold" : "text-muted"}
                      />
                    )}
                    <TextLink href={`/showings/${showing.key}?${query.toString()}`}>
                      {ui.showing.open}
                    </TextLink>
                  </div>
                  <PreviewPanel />
                </li>
              );
            })}
          </Rows>
        )}
      </Card>
      {pending.length > 0 ? (
        <Card title={ui.sections.pending}>
          <Rows>
            {pending.map((slug) => (
              <li class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span class="min-w-0 font-semibold">{slug}</span>
                <ActionForm action={`/hunts/${hunt.id}/confirm`}>
                  <input type="hidden" name="slug" value={slug} />
                  <Button label={ui.actions.confirm} icon="check" size="sm" variant="primary" />
                </ActionForm>
              </li>
            ))}
          </Rows>
        </Card>
      ) : null}
      <HallZonesCard hunt={hunt} state={props.state} />
    </>
  );
}

function HallZonesCard(props: { hunt: Hunt; state: HuntState | undefined }) {
  const { hunt } = props;
  const rooms = new Map<string, { room: string; showingKey: string }>();
  for (const showing of Object.values(props.state?.showings ?? {})) {
    const key = showing.hallKey;
    if (key !== null && !rooms.has(key)) rooms.set(key, { room: showing.screenName ?? showing.room, showingKey: showing.key });
  }
  const zones = Object.entries(hunt.hallZones);
  const toReconfirm = props.state?.hallsToReconfirm ?? [];
  return (
    <Card title={ui.sections.halls}>
      {zones.length === 0 ? <p class="text-sm text-muted">{ui.empty.halls}</p> : null}
      <Rows>
        {zones.map(([key, zone]) => (
          <li class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span class="min-w-0">
              <span class="font-semibold">{rooms.get(key)?.room ?? key}</span>
              <span class="text-muted">{` · ${ui.zonePage.zoneSummary(zone.rows.join(", "), zone.seatFrom, zone.seatTo)}`}</span>
            </span>
            {toReconfirm.includes(key) ? <Badge tone="danger">{ui.hallChanged}</Badge> : null}
            <ActionForm action={`/hunts/${hunt.id}/zones/${key}/delete`}>
              <Button label={ui.actions.removeZone} icon="trash2" size="sm" variant="danger" />
            </ActionForm>
          </li>
        ))}
      </Rows>
      {rooms.size > 0 ? (
        <ul class="mt-3 flex flex-col gap-2">
          {[...rooms.values()].map((room) => (
            <li class="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span class="min-w-0">{room.room}</span>
              <LinkButton
                href={`/hunts/${hunt.id}/zone?performance=${room.showingKey}`}
                label={ui.actions.setZone}
                icon="armchair"
                size="sm"
                variant="outline"
              />
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
