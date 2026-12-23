import { addressId, labelOf, splitAddresses } from "../../apprise-address.js";
import type { NotificationSource } from "../../config.js";
import { buttonClass, cx, Field, Icon, Rows, textareaClass } from "../components.js";
import { copy, localized } from "../i18n.js";
import { bodyText, bodyValues, type FormBody } from "./forms.js";

const ui = localized((all) => all.ui.common.destinations);

export interface DestinationChange {
  removed: string[];
  added: string[];
}

export const NO_CHANGE: DestinationChange = { removed: [], added: [] };

export function destinationChangeOf(body: FormBody): DestinationChange {
  return { removed: bodyValues(body, "removeDestination"), added: splitAddresses(bodyText(body, "destinations")) };
}

export function changedDestinations(saved: string[], change: DestinationChange): string[] {
  return [...new Set([...saved.filter((address) => !change.removed.includes(addressId(address))), ...change.added])];
}

function SavedDestination(props: { address: string; removed: boolean }) {
  const label = labelOf(props.address);
  return (
    <li class="group flex min-h-12 items-center justify-between gap-3 py-1">
      <span class="flex min-w-0 flex-wrap gap-x-3">
        <span class="font-semibold group-has-checked:text-muted group-has-checked:line-through">{label}</span>
        <span class="hidden text-muted group-has-checked:inline">{ui.removedOnSave}</span>
      </span>
      <label class={cx(buttonClass("danger", "sm"), "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring")}>
        <input type="checkbox" name="removeDestination" value={addressId(props.address)} checked={props.removed} class="sr-only" />
        <Icon name="trash2" class="group-has-checked:hidden" />
        <span class="group-has-checked:hidden">{copy.ui.common.actions.delete}</span>
        <span class="hidden text-foreground group-has-checked:inline">{ui.undo}</span>
        <span class="sr-only">{label}</span>
      </label>
    </li>
  );
}

export function DestinationFields(props: { saved: string[]; removed: string[]; fromEnv?: { addresses: string[]; source: NotificationSource }; hint?: string; error: string | undefined }) {
  const fixed = props.fromEnv?.addresses ?? [];
  return (
    <div class="flex flex-col gap-3">
      {props.saved.length + fixed.length > 0 ? (
        <Rows class="text-sm">
          {fixed.map((address) => (
            <li class="py-2">{ui.fromEnv(labelOf(address), props.fromEnv?.source ?? "")}</li>
          ))}
          {props.saved.map((address) => (
            <SavedDestination address={address} removed={props.removed.includes(addressId(address))} />
          ))}
        </Rows>
      ) : null}
      <Field label={ui.add} for="destinations" hint={props.hint ?? ui.hint} error={props.error}>
        <textarea id="destinations" name="destinations" rows={3} autocomplete="off" spellcheck={false} class={textareaClass}></textarea>
      </Field>
    </div>
  );
}
