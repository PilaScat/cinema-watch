import { addressId, labelOf, splitAddresses } from "../../apprise-address.js";
import type { NotificationSource } from "../../config.js";
import { Field, textareaClass } from "../components.js";
import { localized } from "../i18n.js";
import { bodyText, bodyValues, CheckBox, type FormBody } from "./forms.js";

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

export function DestinationFields(props: { saved: string[]; removed: string[]; fromEnv?: { addresses: string[]; source: NotificationSource }; hint?: string; error: string | undefined }) {
  const fixed = props.fromEnv?.addresses ?? [];
  return (
    <div class="flex flex-col gap-3">
      {props.saved.length + fixed.length > 0 ? (
        <ul class="flex flex-col gap-2 text-sm">
          {fixed.map((address) => (
            <li>{ui.fromEnv(labelOf(address), props.fromEnv?.source ?? "")}</li>
          ))}
          {props.saved.map((address) => (
            <li>
              <CheckBox name="removeDestination" value={addressId(address)} label={ui.remove(labelOf(address))} checked={props.removed.includes(addressId(address))} />
            </li>
          ))}
        </ul>
      ) : null}
      <Field label={ui.add} for="destinations" hint={props.hint ?? ui.hint} error={props.error}>
        <textarea id="destinations" name="destinations" rows={3} autocomplete="off" spellcheck={false} class={textareaClass}></textarea>
      </Field>
    </div>
  );
}
