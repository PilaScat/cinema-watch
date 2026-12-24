import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Child } from "hono/jsx";
import { AccessError } from "../../access/access.js";
import { CHALLENGE_MS } from "../../access/passkeys.js";
import { MAX_PASSWORD, MIN_PASSWORD } from "../../access/passwords.js";
import { renderPage, type AppDeps, type AppEnv } from "../app.js";
import { Button, Card, Disclosure, Field, inputClass, Notice } from "../components.js";
import { localized } from "../i18n.js";
import { NewPasswordFields, passwordIn, RESET_COMMAND, UserNameField } from "../parts/access.js";
import { bodyText } from "../parts/forms.js";
import { fromOf, localPath } from "../parts/navigation.js";
import type { AccessServices } from "../session.js";

const ui = localized((all) => all.ui.common);
const CHALLENGE_COOKIE = "cw_challenge";

type PageContext = Context<AppEnv>;

function Entry(props: { title: string; description?: string; error?: string | null; children: Child }) {
  return (
    <div class="mx-auto max-w-sm">
      <Card title={props.title}>
        {props.description ? <p class="mb-4 text-sm text-muted">{props.description}</p> : null}
        {props.error ? <Notice tone="danger">{props.error}</Notice> : null}
        {props.children}
      </Card>
    </div>
  );
}

function FromField(props: { from: string }) {
  return <input type="hidden" name="from" value={props.from} />;
}

function PasskeyLogin(props: { from: string }) {
  return (
    <div data-passkey-area data-passkey-login={props.from} hidden class="mb-4 flex flex-col gap-4">
      <Button type="button" label={ui.login.withPasskey} icon="fingerprintPattern" variant="primary" />
      <p data-passkey-problem role="alert" hidden class="text-sm font-semibold text-danger">
        {ui.login.passkeyFailed}
      </p>
      <p class="flex items-center gap-3 text-sm text-muted before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">{ui.login.or}</p>
    </div>
  );
}

function LoginPage(props: { from: string; hasPasskeys: boolean; isUnreadable: boolean; error: string | null }) {
  return (
    <Entry title={ui.login.title} error={props.error ?? (props.isUnreadable ? ui.login.unreadable : null)}>
      {props.hasPasskeys ? <PasskeyLogin from={props.from} /> : null}
      <form method="post" action="/login" class="flex flex-col gap-4">
        <UserNameField />
        <FromField from={props.from} />
        <Field label={ui.login.password} for="password">
          <input id="password" name="password" type="password" required maxlength={MAX_PASSWORD} autocomplete="current-password" class={inputClass} />
        </Field>
        <Button label={ui.login.submit} icon="logIn" variant={props.hasPasskeys ? "outline" : "primary"} />
      </form>
      <div class="mt-5 -mb-5">
        <Disclosure title={ui.login.lost} open={props.isUnreadable}>
          <p class="text-sm text-muted">{ui.login.lostHint}</p>
          <code class="mt-2 block rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs break-words">{RESET_COMMAND}</code>
        </Disclosure>
      </div>
    </Entry>
  );
}

function SetupPage(props: { from: string; error: string | null }) {
  return (
    <Entry title={ui.setup.title} description={ui.setup.description} error={props.error}>
      <form method="post" action="/setup" class="flex flex-col gap-4">
        <UserNameField />
        <FromField from={props.from} />
        <NewPasswordFields />
        <Button label={ui.setup.submit} icon="check" variant="primary" />
      </form>
    </Entry>
  );
}

function originOf(c: PageContext): string {
  const origin = c.req.header("origin") ?? "";
  return URL.canParse(origin) ? origin : new URL(c.req.url).origin;
}

export function registerAccessRoutes(app: Hono<AppEnv>, deps: AppDeps, services: AccessServices): void {
  const { access, passkeys, lockout, session, addressOf, attemptOf, isSecure } = services;
  const { logger } = deps.watcher;

  function rememberChallenge(c: PageContext, ticket: string): void {
    setCookie(c, CHALLENGE_COOKIE, ticket, { path: "/", httpOnly: true, sameSite: "Strict", secure: isSecure(c), maxAge: CHALLENGE_MS / 1000 });
  }

  function takeChallenge(c: PageContext): string | undefined {
    const ticket = getCookie(c, CHALLENGE_COOKIE);
    deleteCookie(c, CHALLENGE_COOKIE, { path: "/" });
    return ticket;
  }

  async function unlessRefused<T>(verify: () => Promise<T>): Promise<T | null> {
    try {
      return await verify();
    } catch (error) {
      logger.warn("passkey refused", { error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  async function loginPage(c: PageContext, from: string, error: string | null) {
    const { mode, passkeys: known } = c.get("access") ?? (await access.state());
    const { host } = new URL(c.req.url);
    return renderPage(c, deps, {
      title: ui.login.title,
      section: "none",
      status: error === null ? 200 : 400,
      body: <LoginPage from={from} hasPasskeys={known.some((passkey) => new URL(passkey.origin).host === host)} isUnreadable={mode === "recovery"} error={error} />,
    });
  }

  function setupPage(c: PageContext, from: string, error: string | null) {
    return renderPage(c, deps, { title: ui.setup.title, section: "none", status: error === null ? 200 : 400, body: <SetupPage from={from} error={error} /> });
  }

  app.get("/setup", (c) => (c.get("access")?.mode === "setup" ? setupPage(c, fromOf(c) ?? "/", null) : c.redirect("/", 303)));

  app.post("/setup", async (c) => {
    const form = await c.req.parseBody();
    const password = passwordIn(form, "password");
    const from = localPath(bodyText(form, "from")) ?? "/";
    if (c.get("access")?.mode !== "setup") return c.redirect("/login", 303);
    if (password !== passwordIn(form, "repeat")) return setupPage(c, from, ui.passwords.different);
    try {
      await session.open(c, await access.create(password));
    } catch (error) {
      if (!(error instanceof AccessError)) throw error;
      return error.code === "length" ? setupPage(c, from, ui.passwords.length(MIN_PASSWORD)) : c.redirect("/login", 303);
    }
    logger.info("password created", { address: addressOf(c) });
    return c.redirect(from, 303);
  });

  app.get("/login", (c) => {
    if (c.get("access")?.mode === "setup") return c.redirect("/setup", 303);
    return c.get("signedIn") === true ? c.redirect(fromOf(c) ?? "/", 303) : loginPage(c, fromOf(c) ?? "/", null);
  });

  app.post("/login", async (c) => {
    if (c.get("access")?.mode === "setup") return c.redirect("/setup", 303);
    const attempt = attemptOf(c);
    const form = await c.req.parseBody();
    const from = localPath(bodyText(form, "from")) ?? "/";
    if (!lockout.tryOnce(attempt)) return loginPage(c, from, ui.login.locked);
    const sessionKey = await access.unlock(passwordIn(form, "password"));
    if (sessionKey === null) return loginPage(c, from, ui.login.wrong);
    lockout.succeed(attempt);
    await session.open(c, sessionKey);
    return c.redirect(from, 303);
  });

  app.post("/login/passkey/options", async (c) => {
    const { options, ticket } = await passkeys.loginOptions(originOf(c));
    rememberChallenge(c, ticket);
    return c.json(options);
  });

  app.post("/login/passkey", async (c) => {
    const ticket = takeChallenge(c);
    const sessionKey = await unlessRefused(async () => passkeys.login(ticket, await c.req.json<AuthenticationResponseJSON>()));
    if (sessionKey === null) return c.json({ ok: false }, 401);
    await session.open(c, sessionKey);
    return c.json({ ok: true });
  });

  app.post("/logout", (c) => {
    session.close(c);
    return c.redirect("/login", 303);
  });

  app.post("/settings/passkeys/options", async (c) => {
    const { options, ticket } = await passkeys.registrationOptions(originOf(c));
    rememberChallenge(c, ticket);
    return c.json(options);
  });

  app.post("/settings/passkeys", async (c) => {
    const ticket = takeChallenge(c);
    const added = await unlessRefused(async () => {
      const { name, response } = await c.req.json<{ name: string; response: RegistrationResponseJSON }>();
      return passkeys.register(originOf(c), ticket, String(name), response);
    });
    return added === true ? c.json({ ok: true }) : c.json({ ok: false }, 400);
  });

  app.post("/settings/passkeys/:id/delete", async (c) => {
    try {
      await session.open(c, await access.removePasskey(c.req.param("id")));
    } catch (error) {
      if (!(error instanceof AccessError)) throw error;
      return c.redirect("/settings#access", 303);
    }
    return c.redirect("/settings?access=deleted#access", 303);
  });
}
