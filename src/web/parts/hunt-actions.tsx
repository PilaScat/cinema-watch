import type { Hunt, HuntState } from "../../model.js";
import { ActionForm, Badge, Button, LinkButton, MoreMenu, type Size, type Tone } from "../components.js";
import { copy, formatDay, formatTime, localized } from "../i18n.js";
import { withQuery } from "./navigation.js";

const actions = localized((all) => all.ui.common.actions);
const states = localized((all) => all.ui.common.states);
const ui = localized((all) => all.ui.hunts);

function mutedAt(state: HuntState | undefined, now: number): boolean {
  return (state?.mutedUntil ?? 0) > now;
}

export function isActive(hunt: Hunt): boolean {
  return hunt.enabled && hunt.archivedAt === null;
}

function windowText(hunt: Hunt): string {
  const home = copy.ui.home;
  return hunt.window.kind === "fixed" ? home.windowFixed(formatDay(hunt.window.from), formatDay(hunt.window.to)) : home.windowNext(hunt.window.days);
}

export function huntSummary(hunt: Hunt, theatreNames: Record<string, string>): string {
  const theatres = hunt.theatres.map((slug) => theatreNames[slug] ?? slug).join(", ");
  return [theatres, hunt.formats.length > 0 ? hunt.formats.join(", ") : copy.ui.home.allFormats, windowText(hunt)].join(" · ");
}

function stateOf(hunt: Hunt, state: HuntState | undefined, now: number): { tone: Tone; text: string } {
  if (hunt.archivedAt !== null) return { tone: "muted", text: states.archived };
  if (!hunt.enabled) return { tone: "muted", text: states.paused };
  if (state?.mutedUntil && mutedAt(state, now)) return { tone: "neutral", text: states.muted(formatTime(state.mutedUntil)) };
  if (state?.lastRun && !state.lastRun.ok) return { tone: "danger", text: states.failed };
  return { tone: "success", text: states.active };
}

interface HuntNow {
  hunt: Hunt;
  state: HuntState | undefined;
  now: number;
}

export function StateBadge(props: HuntNow) {
  const badge = stateOf(props.hunt, props.state, props.now);
  return <Badge tone={badge.tone}>{badge.text}</Badge>;
}

export function RoundTimes(props: HuntNow) {
  const { state } = props;
  return (
    <span class="flex flex-wrap gap-x-4 text-xs text-muted">
      {state?.lastRun ? <span>{copy.ui.home.lastRun(formatTime(state.lastRun.at))}</span> : null}
      {isActive(props.hunt) && state?.nextRunAt ? <span>{copy.ui.home.nextRun(formatTime(state.nextRunAt))}</span> : null}
    </span>
  );
}

export function RoundActions(props: HuntNow & { size: Size }) {
  const { hunt, size } = props;
  if (hunt.archivedAt !== null) {
    return (
      <ActionForm action={`/hunts/${hunt.id}/restore`}>
        <Button label={ui.actions.restore} icon="refreshCw" size={size} variant="outline" />
      </ActionForm>
    );
  }
  const stopped = !hunt.enabled || mutedAt(props.state, props.now);
  return (
    <>
      {hunt.enabled ? (
        <ActionForm action={`/hunts/${hunt.id}/refresh`}>
          <Button label={actions.refresh} icon="refreshCw" size={size} />
        </ActionForm>
      ) : null}
      <ActionForm action={`/hunts/${hunt.id}/${stopped ? "resume" : "mute"}`}>
        <Button label={stopped ? actions.resume : actions.mute} icon={!hunt.enabled ? "play" : stopped ? "bell" : "bellOff"} size={size} variant="outline" />
      </ActionForm>
    </>
  );
}

export function MoreActions(props: { hunt: Hunt }) {
  const { hunt } = props;
  return (
    <MoreMenu label={actions.more}>
      <LinkButton href={withQuery("/log", { hunt: hunt.id })} label={copy.ui.log.title} icon="scrollText" variant="ghost" />
      {isActive(hunt) ? (
        <ActionForm action={`/hunts/${hunt.id}/pause`}>
          <Button label={ui.actions.pause} icon="pause" variant="ghost" />
        </ActionForm>
      ) : null}
      <ActionForm action={`/hunts/${hunt.id}/send`}>
        <Button label={ui.actions.send} icon="send" variant="ghost" />
      </ActionForm>
      <ActionForm action={`/hunts/${hunt.id}/delete`}>
        <Button label={ui.actions.deleteHunt} icon="trash2" variant="danger" confirm={actions.confirmDelete} />
      </ActionForm>
    </MoreMenu>
  );
}
