import type { AccessState, Passkey } from "../../access/access.js";
import { MAX_PASSKEY_NAME, siteOf } from "../../access/passkeys.js";
import { MAX_PASSWORD, MIN_PASSWORD } from "../../access/passwords.js";
import { ActionForm, Button, Disclosure, Field, inputClass, Rows } from "../components.js";
import { copy, formatDayOf, localized } from "../i18n.js";
import type { FormBody } from "./forms.js";

const ui = localized((all) => all.ui.settings.access);
const passwords = localized((all) => all.ui.common.passwords);

export const RESET_COMMAND = "docker exec cinema-watch node dist/reset-password.js";

export interface PasswordErrors {
  current?: string;
  password?: string;
  repeat?: string;
}

export function passwordIn(form: FormBody, name: string): string {
  const value = form[name];
  return typeof value === "string" ? value : "";
}

export function UserNameField() {
  return <input type="text" name="username" value="cinema-watch" autocomplete="username" hidden />;
}

export function NewPasswordFields(props: { errors?: PasswordErrors }) {
  const limits = { required: true, minlength: MIN_PASSWORD, maxlength: MAX_PASSWORD, autocomplete: "new-password" };
  return (
    <>
      <Field label={passwords.new} for="password" hint={passwords.length(MIN_PASSWORD)} error={props.errors?.password}>
        <input id="password" name="password" type="password" class={inputClass} {...limits} />
      </Field>
      <Field label={passwords.repeat} for="repeat" error={props.errors?.repeat}>
        <input id="repeat" name="repeat" type="password" class={inputClass} {...limits} />
      </Field>
    </>
  );
}

function PasswordForm(props: { hasPassword: boolean; errors: PasswordErrors }) {
  const label = props.hasPassword ? ui.change : ui.create;
  return (
    <Disclosure title={label} open={Object.keys(props.errors).length > 0}>
      <form method="post" action="/settings/password" class="flex max-w-md flex-col gap-4">
        <UserNameField />
        {props.hasPassword ? (
          <Field label={ui.current} for="current" error={props.errors.current}>
            <input id="current" name="current" type="password" required maxlength={MAX_PASSWORD} autocomplete="current-password" class={inputClass} />
          </Field>
        ) : null}
        <NewPasswordFields errors={props.errors} />
        <div>
          <Button label={label} icon="check" variant="outline" />
        </div>
      </form>
    </Disclosure>
  );
}

function PasskeyRow(props: { passkey: Passkey }) {
  const { id, name, origin, createdAt, usedAt } = props.passkey;
  const dates = [ui.createdOn(formatDayOf(createdAt)), usedAt === null ? ui.neverUsed : ui.usedOn(formatDayOf(usedAt))];
  return (
    <li class="flex min-h-12 items-center justify-between gap-3 py-2">
      <span class="flex min-w-0 flex-col">
        <span class="font-semibold break-words">{name}</span>
        <span class="text-xs break-words text-muted">{[siteOf(origin), ...dates].join(" · ")}</span>
      </span>
      <ActionForm action={`/settings/passkeys/${encodeURIComponent(id)}/delete`}>
        <Button label={copy.ui.common.actions.delete} icon="trash2" size="sm" variant="danger" confirm={copy.ui.common.actions.confirmDelete} />
      </ActionForm>
    </li>
  );
}

function PasskeyForm() {
  return (
    <>
      <form data-passkey-area data-passkey-form hidden class="flex max-w-md flex-col gap-4">
        <Field label={ui.passkeyName} for="passkey-name">
          <input id="passkey-name" name="name" type="text" required maxlength={MAX_PASSKEY_NAME} autocomplete="off" class={inputClass} />
        </Field>
        <p data-passkey-problem role="alert" hidden class="text-sm font-semibold text-danger">
          {ui.passkeyFailed}
        </p>
        <div>
          <Button label={ui.addPasskey} icon="fingerprintPattern" variant="outline" />
        </div>
      </form>
      <p data-passkey-blocked="insecure" hidden class="text-sm text-muted">
        {ui.needsHttps}
      </p>
      <p data-passkey-blocked="unsupported" hidden class="text-sm text-muted">
        {ui.unsupported}
      </p>
    </>
  );
}

export function AccessFields(props: { state: AccessState; errors: PasswordErrors }) {
  const { mode, passkeys } = props.state;
  return (
    <div class="flex flex-col gap-4">
      {mode === "variable" ? <p class="text-sm">{ui.fixed}</p> : <PasswordForm hasPassword={mode === "password"} errors={props.errors} />}
      <h4 class="text-sm font-semibold">{ui.passkeys}</h4>
      {passkeys.length === 0 ? (
        <p class="text-sm text-muted">{ui.noPasskeys}</p>
      ) : (
        <Rows class="text-sm">
          {passkeys.map((passkey) => (
            <PasskeyRow passkey={passkey} />
          ))}
        </Rows>
      )}
      <PasskeyForm />
    </div>
  );
}
