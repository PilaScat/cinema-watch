import type { Hunt, HuntState } from "../../model.js";
import { ActionForm, Button } from "../components.js";
import { localized } from "../i18n.js";

const actions = localized((all) => all.ui.common.actions);

export function RoundActions(props: { hunt: Hunt; state: HuntState | undefined; now: number; muteSize: "icon" | "sm" }) {
  const { hunt } = props;
  if (!hunt.enabled || hunt.archivedAt !== null) return null;
  const muted = (props.state?.mutedUntil ?? 0) > props.now;
  return (
    <>
      <ActionForm action={`/hunts/${hunt.id}/refresh`}>
        <Button label={actions.refresh} icon="refreshCw" size="sm" />
      </ActionForm>
      <ActionForm action={`/hunts/${hunt.id}/${muted ? "resume" : "mute"}`}>
        <Button label={muted ? actions.resume : actions.mute} icon={muted ? "bell" : "bellOff"} size={props.muteSize} variant="outline" />
      </ActionForm>
    </>
  );
}
