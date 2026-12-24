import { addressId, splitAddresses } from "../../apprise-address.js";
import type { NotificationSource } from "../../config.js";
import { cleanName, MAX_DESTINATION_NAME, type DestinationNaming, type DestinationView } from "../../destinations.js";
import type { DeliveryProblem, Hunt } from "../../model.js";
import type { Watcher } from "../../watcher.js";
import { Button, buttonClass, cx, Disclosure, Field, Icon, inputClass, Notice, Rows, textareaClass, TextLink } from "../components.js";
import { copy, formatDayTime, localized } from "../i18n.js";
import { bodyText, bodyValues, TextField, type FormBody } from "./forms.js";

const ui = localized((all) => all.ui.common.destinations);
const NAME_FIELD = "destinationName";
const NAME_PREFIX = `${NAME_FIELD}-`;
const TEST_FORM = "destination-test";

export interface DestinationChange {
  removed: string[];
  added: string[];
  addedName: string;
  names: Record<string, string>;
}

export const NO_CHANGE: DestinationChange = { removed: [], added: [], addedName: "", names: {} };

export function destinationChangeOf(body: FormBody): DestinationChange {
  const renamed = Object.keys(body).filter((field) => field.startsWith(NAME_PREFIX));
  return {
    removed: bodyValues(body, "removeDestination"),
    added: splitAddresses(bodyText(body, "destinations")),
    addedName: cleanName(bodyText(body, NAME_FIELD)),
    names: Object.fromEntries(renamed.map((field) => [field.slice(NAME_PREFIX.length), cleanName(bodyText(body, field))])),
  };
}

export function changedDestinations(saved: string[], change: DestinationChange): string[] {
  return [...new Set([...saved.filter((address) => !change.removed.includes(addressId(address))), ...change.added])];
}

export function namingOf(change: DestinationChange): DestinationNaming {
  return { chosen: change.names, added: { name: change.addedName, addresses: change.added } };
}

export function destinationErrors(change: DestinationChange): Record<string, string> {
  const unnamed = Object.entries(change.names).filter(([id, name]) => name === "" && !change.removed.includes(id));
  return {
    ...Object.fromEntries(unnamed.map(([id]) => [`${NAME_PREFIX}${id}`, ui.nameMissing])),
    ...(change.added.length > 0 && change.addedName === "" ? { [NAME_FIELD]: ui.nameMissing } : {}),
    ...(change.added.length === 0 && change.addedName !== "" ? { destinations: ui.addressMissing } : {}),
  };
}

export function DestinationTestForm() {
  return <form id={TEST_FORM} method="post" data-failed={ui.testFailed} />;
}

function TestButton(props: { id: string }) {
  return <Button label={ui.test} icon="send" variant="outline" form={TEST_FORM} formaction={`/destinations/${props.id}/test`} />;
}

function OutcomeLine(props: { problem: DeliveryProblem | null }) {
  return (
    <p role="status" class="text-xs font-semibold text-danger data-[ok=true]:text-success">
      {props.problem === null ? null : ui.notReceiving(formatDayTime(props.problem.since), props.problem.reason)}
    </p>
  );
}

function FixedDestination(props: { view: DestinationView; source: NotificationSource }) {
  return (
    <li class="flex flex-col gap-1.5 py-3 first:pt-0" data-destination>
      <span class="text-xs text-muted">{ui.fromEnv(props.view.detail, props.source ?? "")}</span>
      <div class="flex min-h-10 flex-wrap items-center justify-between gap-2">
        <span class="font-semibold">{props.view.name}</span>
        <TestButton id={props.view.id} />
      </div>
      <OutcomeLine problem={props.view.problem} />
    </li>
  );
}

function SavedDestination(props: { view: DestinationView; name: string; removed: boolean; error: string | undefined }) {
  const { view } = props;
  const field = `${NAME_PREFIX}${view.id}`;
  return (
    <li class="group flex flex-col gap-1.5 py-3 first:pt-0" data-destination>
      <label for={field} class="text-xs text-muted">
        <span class="sr-only">{ui.name} </span>
        {view.detail}
      </label>
      <div class="flex flex-wrap items-center gap-2">
        <input
          id={field}
          name={field}
          value={props.name}
          required
          maxlength={MAX_DESTINATION_NAME}
          autocomplete="off"
          aria-invalid={props.error ? "true" : undefined}
          class={cx(inputClass, "min-w-48 flex-1 font-semibold group-has-checked:text-muted group-has-checked:line-through")}
        />
        <div class="flex items-center gap-2">
          <span class="group-has-checked:hidden">
            <TestButton id={view.id} />
          </span>
          <span class="hidden text-muted group-has-checked:inline">{ui.removedOnSave}</span>
          <label class={cx(buttonClass("danger"), "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring")}>
            <input type="checkbox" name="removeDestination" value={view.id} checked={props.removed} class="sr-only" data-removes={field} />
            <Icon name="trash2" class="group-has-checked:hidden" />
            <span class="group-has-checked:hidden">{copy.ui.common.actions.delete}</span>
            <span class="hidden text-foreground group-has-checked:inline">{ui.undo}</span>
            <span class="sr-only">{view.name}</span>
          </label>
        </div>
      </div>
      {props.error ? <p class="text-xs font-semibold text-danger">{props.error}</p> : null}
      <OutcomeLine problem={view.problem} />
    </li>
  );
}

function NewDestination(props: { name: string; hint: string | undefined; errors: Record<string, string> }) {
  return (
    <div class="flex flex-col gap-4" data-together>
      <TextField name={NAME_FIELD} label={ui.name} value={props.name} maxlength={MAX_DESTINATION_NAME} autocomplete="off" error={props.errors[NAME_FIELD]} />
      <Field label={ui.address} for="destinations" hint={props.hint ?? ui.hint} error={props.errors["destinations"]}>
        <textarea id="destinations" name="destinations" rows={3} autocomplete="off" spellcheck={false} class={textareaClass}></textarea>
      </Field>
    </div>
  );
}

export function DestinationFields(props: {
  saved: DestinationView[];
  change: DestinationChange;
  fixed?: { views: DestinationView[]; source: NotificationSource };
  hint?: string;
  errors: Record<string, string>;
}) {
  const { change, errors, fixed } = props;
  const isAdding = errors[NAME_FIELD] !== undefined || errors["destinations"] !== undefined || change.addedName !== "";
  const adding = <NewDestination name={change.addedName} hint={props.hint} errors={errors} />;
  if (props.saved.length + (fixed?.views.length ?? 0) === 0) return adding;
  return (
    <div class="-mb-4 text-sm">
      <Rows>
        {fixed?.views.map((view) => (
          <FixedDestination view={view} source={fixed.source} />
        ))}
        {props.saved.map((view) => (
          <SavedDestination view={view} name={change.names[view.id] ?? view.name} removed={change.removed.includes(view.id)} error={errors[`${NAME_PREFIX}${view.id}`]} />
        ))}
      </Rows>
      <Disclosure title={ui.add} open={isAdding}>
        {adding}
      </Disclosure>
    </div>
  );
}

interface DestinationAlert {
  view: DestinationView;
  href: string;
  link: string;
}

function alertsOf(watcher: Watcher, hunts: Hunt[]): DestinationAlert[] {
  const main = watcher.destinationViews(watcher.destinations().addresses).map((view) => ({ view, href: "/settings#alerts", link: ui.settingsLink }));
  const extra = hunts.flatMap((hunt) => watcher.destinationViews(hunt.extraNotifications).map((view) => ({ view, href: `/hunts/${hunt.id}/edit`, link: ui.huntLink })));
  return [...new Map([...extra, ...main].map((alert) => [alert.view.id, alert])).values()];
}

export function NotReceivingNotice(props: { watcher: Watcher; hunts: Hunt[] }) {
  const lines = alertsOf(props.watcher, props.hunts).flatMap(({ view, href, link }) => {
    if (view.problem === null) return [];
    return [{ text: ui.oneNotReceiving(view.name, formatDayTime(view.problem.since), view.problem.reason.replace(/\.$/, "")), href, link }];
  });
  if (lines.length === 0) return null;
  return (
    <Notice tone="danger">
      <ul class="flex flex-col gap-1">
        {lines.map((line) => (
          <li>
            {line.text} <TextLink href={line.href}>{line.link}</TextLink>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
