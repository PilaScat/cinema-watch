import type { Hono } from "hono";
import type { Child } from "hono/jsx";
import { issueLines, type NotificationSource } from "../../config.js";
import type { DestinationView } from "../../destinations.js";
import { isLocale, LOCALE_NAMES, LOCALES, type Locale } from "../../i18n/index.js";
import type { Config, Settings } from "../../model.js";
import { pageContext, renderPage, type AppDeps, type AppEnv } from "../app.js";
import { PageScript } from "../layout.js";
import { Button, Card, cx, Field, FilePicker, Icon, inputClass, LinkButton, Notice, PageHeader, SaveBar, segmentClass, Segments, textareaClass, textLinkClass, type Tone } from "../components.js";
import type { IconName } from "../icon-set.js";
import { copy, localized } from "../i18n.js";
import type { AccessState } from "../../access/access.js";
import { MAX_PASSWORD, MIN_PASSWORD } from "../../access/passwords.js";
import { AccessFields, passwordIn, type PasswordErrors } from "../parts/access.js";
import type { AccessServices } from "../session.js";
import {
  AddDevice,
  changedDestinations,
  destinationChangeOf,
  destinationErrors,
  DestinationFields,
  DestinationTestForm,
  DeviceForm,
  editsOf,
  NO_CHANGE,
  type DestinationChange,
} from "../parts/destinations.js";
import {
  absoluteSummary,
  bodyText,
  bodyValues,
  CheckBox,
  FormGrid,
  noErrors,
  nullableNumber,
  numberOf,
  optionalText,
  splitErrors,
  splitList,
  TextField,
  Wide,
  zoneFromValues,
  zoneValuesFromBody,
  zoneValuesOf,
  ZoneFields,
  type FieldErrors,
  type FormBody,
  type ZoneValues,
} from "../parts/forms.js";

type PageContext = Parameters<typeof renderPage>[0];

const ui = localized((all) => all.ui.settings);
const destinationTexts = localized((all) => all.ui.common.destinations);
const EXPORT_NAME = "cinema-watch-config.json";

interface SettingsValues {
  destinations: DestinationChange;
  publicUrl: string;
  interval: string;
  quietFrom: string;
  quietTo: string;
  digestEnabled: boolean;
  digestTime: string;
  albumSize: string;
  threshold: string;
  sellableTypes: string;
  zone: ZoneValues;
  home: string;
  radiusKm: string;
  t18Hosts: string;
  language: string;
  walletIssuerId: string;
}

interface PageNotice {
  tone: Tone;
  text: string;
  lines?: string[];
}

function valuesOfSettings(settings: Settings): SettingsValues {
  return {
    destinations: NO_CHANGE,
    publicUrl: settings.publicUrl ?? "",
    interval: String(settings.defaultIntervalMinutes),
    quietFrom: settings.quietHours?.from ?? "",
    quietTo: settings.quietHours?.to ?? "",
    digestEnabled: settings.digest.enabled,
    digestTime: settings.digest.time,
    albumSize: String(settings.albumSize),
    threshold: String(settings.defaultLastSeatsThreshold),
    sellableTypes: settings.sellableTypes.join(", "),
    zone: zoneValuesOf(settings.defaultZone),
    home: settings.home === null ? "" : `${settings.home.lat}, ${settings.home.lon}`,
    radiusKm: settings.radiusKm === null ? "" : String(settings.radiusKm),
    t18Hosts: settings.t18Hosts.join(", "),
    language: settings.language,
    walletIssuerId: settings.wallet?.issuerId ?? "",
  };
}

function valuesOfBody(body: FormBody): SettingsValues {
  return {
    destinations: destinationChangeOf(body),
    publicUrl: bodyText(body, "publicUrl"),
    interval: bodyText(body, "interval"),
    quietFrom: bodyText(body, "quietFrom"),
    quietTo: bodyText(body, "quietTo"),
    digestEnabled: bodyValues(body, "digestEnabled").length > 0,
    digestTime: bodyText(body, "digestTime"),
    albumSize: bodyText(body, "albumSize"),
    threshold: bodyText(body, "threshold"),
    sellableTypes: bodyText(body, "sellableTypes"),
    zone: zoneValuesFromBody(body, "zone"),
    home: bodyText(body, "home"),
    radiusKm: bodyText(body, "radiusKm"),
    t18Hosts: bodyText(body, "t18Hosts"),
    language: bodyText(body, "messageLanguage"),
    walletIssuerId: bodyText(body, "walletIssuerId"),
  };
}

function hostOfEntry(entry: string): string {
  return entry.toLowerCase().replace(/^https:\/\//, "").replace(/\/+$/, "");
}

function homeOf(text: string): { lat: number; lon: number } | null {
  if (text === "") return null;
  const [lat, lon, ...rest] = text.split(",").map((part) => numberOf(part.trim()));
  return rest.length > 0 || lat === undefined || lon === undefined ? { lat: Number.NaN, lon: Number.NaN } : { lat, lon };
}

function keyOf(text: string): { clientEmail: string; privateKey: string } {
  try {
    const parsed: unknown = JSON.parse(text);
    const email: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "client_email") : undefined;
    const key: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "private_key") : undefined;
    return { clientEmail: typeof email === "string" ? email : "", privateKey: typeof key === "string" ? key : "" };
  } catch {
    return { clientEmail: "", privateKey: "" };
  }
}

function walletOf(issuerId: string, change: WalletChange, base: Settings["wallet"]): Settings["wallet"] {
  if (change.key !== "") return { issuerId, ...keyOf(change.key) };
  return base === null ? null : { ...base, issuerId };
}

interface WalletChange {
  key: string;
}

function settingsOfValues(values: SettingsValues, base: Settings, walletChange: WalletChange): Settings {
  return {
    notifications: changedDestinations(base.notifications, values.destinations),
    publicUrl: optionalText(values.publicUrl),
    defaultIntervalMinutes: numberOf(values.interval),
    quietHours: values.quietFrom === "" && values.quietTo === "" ? null : { from: values.quietFrom, to: values.quietTo },
    digest: { enabled: values.digestEnabled, time: values.digestTime },
    albumSize: numberOf(values.albumSize),
    defaultLastSeatsThreshold: numberOf(values.threshold),
    sellableTypes: splitList(values.sellableTypes),
    defaultZone: zoneFromValues(values.zone, base.defaultZone),
    home: homeOf(values.home),
    radiusKm: nullableNumber(values.radiusKm),
    t18Hosts: [...new Set(splitList(values.t18Hosts).map(hostOfEntry))],
    favouriteTheatres: base.favouriteTheatres,
    language: isLocale(values.language) ? values.language : base.language,
    wallet: walletOf(values.walletIssuerId, walletChange, base.wallet),
  };
}

const SETTINGS_FIELDS: Record<string, string> = {
  notifications: "destinations",
  publicUrl: "publicUrl",
  defaultIntervalMinutes: "interval",
  "quietHours.from": "quietFrom",
  "quietHours.to": "quietTo",
  quietHours: "quietFrom",
  "digest.time": "digestTime",
  albumSize: "albumSize",
  defaultLastSeatsThreshold: "threshold",
  sellableTypes: "sellableTypes",
  defaultZone: "zone",
  radiusKm: "radiusKm",
  t18Hosts: "t18Hosts",
  "wallet.issuerId": "walletIssuerId",
  "wallet.clientEmail": "walletKey",
  "wallet.privateKey": "walletKey",
};

function settingsFieldOf(rest: string): string | null {
  const head = rest.split("[")[0] ?? "";
  if (head.startsWith("defaultZone")) return "zone";
  if (head.startsWith("home")) return "home";
  return SETTINGS_FIELDS[head] ?? null;
}

const THEMES: Array<{ choice: "light" | "dark" | "system"; icon: IconName }> = [
  { choice: "light", icon: "sun" },
  { choice: "dark", icon: "moon" },
  { choice: "system", icon: "monitor" },
];

const GROUPS = ["alerts", "hunts", "cinemas", "tickets", "app"] as const;

function GroupIndex() {
  return (
    <nav aria-label={ui.index} class="mb-6 flex flex-wrap gap-2">
      {GROUPS.map((group) => (
        <LinkButton href={`#${group}`} label={ui.groups[group]} variant="outline" size="sm" />
      ))}
    </nav>
  );
}

function Group(props: { id: (typeof GROUPS)[number]; children: Child }) {
  return (
    <Card id={props.id} title={ui.groups[props.id]} class="scroll-mt-4">
      <div class="flex flex-col gap-6">{props.children}</div>
    </Card>
  );
}

function Part(props: { title?: string; id?: string; actions?: Child; children: Child }) {
  return (
    <section id={props.id} class="scroll-mt-4 border-t border-border pt-4 first:border-t-0 first:pt-0">
      {props.title ? (
        <div class="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
          <h3 class="font-semibold">{props.title}</h3>
          {props.actions}
        </div>
      ) : null}
      {props.children}
    </section>
  );
}

function AppearanceChoices(props: { languageChoice: Locale | "auto" }) {
  const common = copy.ui.common;
  return (
    <div class="flex flex-wrap gap-x-10 gap-y-4">
      <div data-needs-js>
        <Segments label={common.theme.label}>
          {THEMES.map((theme) => (
            <button type="button" data-theme-choice={theme.choice} class={segmentClass}>
              <Icon name={theme.icon} />
              {common.theme[theme.choice]}
            </button>
          ))}
        </Segments>
      </div>
      <form method="post" action="/language">
        <Segments label={common.language.label}>
          {(["auto", ...LOCALES] as const).map((choice) => (
            <button name="language" value={choice} aria-pressed={choice === props.languageChoice ? "true" : "false"} class={segmentClass}>
              {choice === "auto" ? common.language.auto : LOCALE_NAMES[choice]}
            </button>
          ))}
        </Segments>
      </form>
    </div>
  );
}

function WalletFields(props: { issuerId: string; email: string | null; errors: Record<string, string> }) {
  return (
    <FormGrid>
      <TextField
        name="walletIssuerId"
        label={ui.fields.walletIssuerId}
        value={props.issuerId}
        hint={ui.fields.walletIssuerIdHint}
        error={props.errors["walletIssuerId"]}
        autocomplete="off"
      />
      <Wide>
        <Field label={ui.fields.walletKey} for="walletKey" hint={ui.fields.walletKeyHint} error={props.errors["walletKey"]}>
          <textarea
            id="walletKey"
            name="walletKey"
            rows={3}
            autocomplete="off"
            spellcheck={false}
            placeholder={props.email === null ? ui.fields.walletUnset : ui.fields.walletSet(props.email)}
            class={textareaClass}
          ></textarea>
        </Field>
        {props.email === null ? null : (
          <div class="mt-3">
            <Button label={ui.fields.walletClear} icon="trash2" variant="danger" form="wallet-delete" confirm={copy.ui.common.actions.confirmDelete} />
          </div>
        )}
      </Wide>
    </FormGrid>
  );
}

function BackupFields() {
  return (
    <>
      <div class="mb-4 flex flex-wrap gap-2">
        <LinkButton href="/settings/export?credentials=0" label={ui.actions.exportWithout} icon="download" variant="outline" />
        <LinkButton href="/settings/export?credentials=1" label={ui.actions.exportWith} icon="download" variant="outline" />
      </div>
      <form method="post" action="/settings/import" enctype="multipart/form-data" class="flex flex-col gap-4">
        <Field label={ui.backup.config} for="config" hint={ui.backup.configHint}>
          <textarea id="config" name="config" rows={3} class={cx(textareaClass, "font-mono")}></textarea>
        </Field>
        <Field label={ui.backup.file} for="file">
          <FilePicker id="file" name="file" accept="application/json,.json" choose={copy.ui.common.file.choose} none={copy.ui.common.file.none} />
        </Field>
        <div>
          <Button label={ui.actions.import} icon="upload" variant="outline" />
        </div>
      </form>
    </>
  );
}

function PageNotices(props: { notice: PageNotice | null; errors: string[] }) {
  const { notice, errors } = props;
  return (
    <>
      {notice ? (
        <Notice tone={notice.tone}>
          {notice.text}
          {notice.lines ? (
            <div class="mt-1">
              <Lines items={notice.lines} />
            </div>
          ) : null}
        </Notice>
      ) : null}
      {errors.length > 0 ? (
        <Notice tone="danger">
          <Lines items={errors} />
        </Notice>
      ) : null}
    </>
  );
}

function Lines(props: { items: string[] }) {
  return (
    <ul>
      {props.items.map((item) => (
        <li>{item}</li>
      ))}
    </ul>
  );
}

function SettingsPage(props: {
  values: SettingsValues;
  errors: FieldErrors;
  destinations: { views: DestinationView[]; devices: DestinationView[]; source: NotificationSource };
  access: AccessState;
  passwordErrors: PasswordErrors;
  walletEmail: string | null;
  zoneKept: string | undefined;
  languageChoice: Locale | "auto";
  notice: PageNotice | null;
}) {
  const { values } = props;
  const fieldError = props.errors.fields;
  const isFixed = props.destinations.source !== "config" && props.destinations.source !== null;
  return (
    <>
      <PageHeader title={ui.title} />
      <PageNotices notice={props.notice} errors={props.errors.general} />
      <GroupIndex />
      <DestinationTestForm />
      <DeviceForm />
      <form id="wallet-delete" method="post" action="/settings/wallet/delete" />
      <div class="flex flex-col gap-4">
        <form method="post" action="/settings" class="flex flex-col gap-4">
          <Group id="alerts">
            <Part title={ui.sections.destinations}>
              <DestinationFields
                saved={[...(isFixed ? [] : props.destinations.views), ...props.destinations.devices]}
                change={values.destinations}
                fixed={isFixed ? props.destinations : undefined}
                hint={isFixed ? ui.fields.envHint : undefined}
                errors={fieldError}
              >
                <AddDevice />
              </DestinationFields>
            </Part>
            <Part title={ui.sections.times}>
              <FormGrid>
                <div class="grid min-w-0 grid-cols-2 gap-4">
                  <TextField name="quietFrom" label={ui.fields.quietFrom} value={values.quietFrom} type="time" error={fieldError["quietFrom"]} />
                  <TextField name="quietTo" label={ui.fields.quietTo} value={values.quietTo} type="time" hint={ui.fields.quietHint} error={fieldError["quietTo"]} />
                </div>
                <div class="grid min-w-0 grid-cols-2 gap-4">
                  <TextField name="digestTime" label={ui.fields.digestTime} value={values.digestTime} type="time" error={fieldError["digestTime"]} />
                  <div class="flex h-10 items-center self-start mt-6.5">
                    <CheckBox name="digestEnabled" value="1" label={ui.fields.digestEnabled} checked={values.digestEnabled} />
                  </div>
                </div>
              </FormGrid>
            </Part>
            <Part title={ui.sections.messages}>
              <FormGrid>
                <Wide>
                  <div class="grid min-w-0 grid-cols-2 gap-4">
                    <Field label={ui.fields.language} for="messageLanguage" hint={ui.fields.languageHint}>
                      <select id="messageLanguage" name="messageLanguage" class={inputClass}>
                        {LOCALES.map((locale) => (
                          <option value={locale} selected={values.language === locale}>
                            {LOCALE_NAMES[locale]}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <TextField name="albumSize" label={ui.fields.albumSize} value={values.albumSize} type="number" min={1} max={10} error={fieldError["albumSize"]} />
                  </div>
                </Wide>
                <Wide>
                  <TextField name="publicUrl" label={ui.fields.publicUrl} value={values.publicUrl} type="url" hint={ui.fields.publicUrlHint} error={fieldError["publicUrl"]} />
                </Wide>
              </FormGrid>
            </Part>
          </Group>
          <Group id="hunts">
            <Part title={ui.sections.rounds}>
              <FormGrid>
                <TextField name="interval" label={ui.fields.interval} value={values.interval} type="number" min={1} max={1440} error={fieldError["interval"]} />
                <TextField name="threshold" label={ui.fields.threshold} value={values.threshold} type="number" min={0} error={fieldError["threshold"]} />
                <Wide>
                  <TextField name="sellableTypes" label={ui.fields.sellableTypes} value={values.sellableTypes} hint={ui.fields.sellableTypesHint} error={fieldError["sellableTypes"]} />
                </Wide>
              </FormGrid>
            </Part>
            <Part title={ui.sections.zone}>
              <ZoneFields
                prefix="zone"
                values={values.zone}
                labels={{ from: ui.fields.zoneFrom, to: ui.fields.zoneTo, center: ui.fields.zoneCenter }}
                error={fieldError["zone"]}
                kept={props.zoneKept}
              />
            </Part>
          </Group>
          <Group id="cinemas">
            <Part title={ui.sections.home}>
              <FormGrid>
                <Wide>
                  <TextField name="home" label={ui.fields.home} value={values.home} hint={ui.fields.homeHint} error={fieldError["home"]} />
                  <button type="button" data-home-picker hidden class={cx("mt-2 text-sm", textLinkClass)}>
                    {ui.fields.homeLocate}
                  </button>
                </Wide>
                <TextField name="radiusKm" label={ui.fields.radiusKm} value={values.radiusKm} type="number" min={1} max={1000} hint={ui.fields.radiusKmHint} error={fieldError["radiusKm"]} />
              </FormGrid>
            </Part>
            <Part title={ui.sections.cinemas}>
              <TextField name="t18Hosts" label={ui.fields.t18Hosts} value={values.t18Hosts} hint={ui.fields.t18HostsHint} error={fieldError["t18Hosts"]} />
            </Part>
          </Group>
          <Group id="tickets">
            <Part id="wallet" title={ui.sections.wallet}>
              <WalletFields issuerId={values.walletIssuerId} email={props.walletEmail} errors={fieldError} />
            </Part>
          </Group>
          <SaveBar>
            <Button label={ui.actions.save} icon="check" variant="primary" />
          </SaveBar>
        </form>
        <Group id="app">
          <Part id="access" title={ui.sections.access}>
            <AccessFields state={props.access} errors={props.passwordErrors} />
          </Part>
          <Part id="appearance" title={ui.sections.appearance}>
            <AppearanceChoices languageChoice={props.languageChoice} />
          </Part>
          <Part title={ui.sections.backup}>
            <BackupFields />
          </Part>
        </Group>
      </div>
    </>
  );
}

export function registerSettingsRoutes(app: Hono<AppEnv>, deps: AppDeps, services: AccessServices): void {
  const watcher = deps.watcher;
  const { access, lockout, session, attemptOf } = services;

  async function page(
    c: PageContext,
    options: { status?: 200 | 400; values?: SettingsValues; errors?: FieldErrors; passwordErrors?: PasswordErrors; notice?: PageNotice | null; importText?: string },
  ) {
    const config: Config = watcher.config();
    const zone = absoluteSummary(config.settings.defaultZone);
    const { addresses, source } = watcher.destinations();
    return renderPage(c, deps, {
      title: ui.title,
      section: "settings",
      status: options.status ?? 200,
      body: (
        <>
        <SettingsPage
          values={options.values ?? valuesOfSettings(config.settings)}
          errors={options.errors ?? noErrors()}
          destinations={{ views: watcher.destinationViews(addresses), devices: watcher.devices.views(), source }}
          access={c.get("access") ?? (await access.state())}
          passwordErrors={options.passwordErrors ?? {}}
          walletEmail={config.settings.wallet?.clientEmail ?? null}
          zoneKept={zone ? ui.fields.zoneKept(zone.rows, zone.seats) : undefined}
          languageChoice={pageContext(c, deps).languageChoice}
          notice={options.notice ?? null}
        />
        <PageScript name="home-picker.js" context={pageContext(c, deps)} />
        </>
      ),
    });
  }

  app.get("/settings", (c) => {
    const done: Array<[query: string, value: string, text: string]> = [
      ["test", "ok", destinationTexts.tested],
      ["device", "added", destinationTexts.deviceAdded],
      ["saved", "1", ui.saved],
      ["wallet", "deleted", ui.walletDeleted],
      ["access", "changed", ui.access.changed],
      ["access", "added", ui.access.passkeyAdded],
      ["access", "deleted", ui.access.passkeyDeleted],
    ];
    const text = done.find(([query, value]) => c.req.query(query) === value)?.[2];
    return page(c, { notice: text === undefined ? null : { tone: "success", text } });
  });

  async function passwordProblem(c: PageContext, given: { current: string; password: string; repeat: string }): Promise<PasswordErrors | null> {
    const { passwords, login } = copy.ui.common;
    if (given.password !== given.repeat) return { repeat: passwords.different };
    if (given.password.length < MIN_PASSWORD || given.password.length > MAX_PASSWORD) return { password: passwords.length(MIN_PASSWORD) };
    if (c.get("access")?.mode !== "password") return null;
    const attempt = attemptOf(c);
    if (!lockout.tryOnce(attempt)) return { current: login.locked };
    if ((await access.unlock(given.current)) === null) return { current: ui.access.wrongCurrent };
    lockout.succeed(attempt);
    return null;
  }

  app.post("/settings/password", async (c) => {
    const form = await c.req.parseBody();
    if (c.get("access")?.mode === "variable") return c.redirect("/settings#access", 303);
    const password = passwordIn(form, "password");
    const passwordErrors = await passwordProblem(c, { current: passwordIn(form, "current"), password, repeat: passwordIn(form, "repeat") });
    if (passwordErrors !== null) return page(c, { status: 400, passwordErrors });
    await session.open(c, await access.change(password));
    return c.redirect("/settings?access=changed#access", 303);
  });

  app.post("/settings/wallet/delete", async (c) => {
    await watcher.saveConfig((config) => ({ ...config, settings: { ...config.settings, wallet: null } }));
    return c.redirect("/settings?wallet=deleted", 303);
  });

  app.post("/settings", async (c) => {
    const body = await c.req.parseBody({ all: true });
    const values = valuesOfBody(body);
    const walletChange = { key: bodyText(body, "walletKey") };
    const fields = destinationErrors(values.destinations);
    if (Object.keys(fields).length > 0) return page(c, { status: 400, values, errors: { fields, general: [] } });
    const result = await watcher.saveConfig((config) => ({ ...config, settings: settingsOfValues(values, config.settings, walletChange) }), editsOf(values.destinations));
    if (result.ok) return c.redirect("/settings?saved=1", 303);
    return page(c, { status: 400, values, errors: splitErrors(issueLines(result.issues, copy.validation), "settings.", settingsFieldOf) });
  });

  app.post("/destinations/:id/test", async (c) => {
    const { ok, problems } = await watcher.sendTest(c.req.param("id"));
    if (c.req.header("accept") === "application/json") return c.json({ ok, text: ok ? destinationTexts.tested : problems.join(", ") });
    if (ok) return c.redirect("/settings?test=ok", 303);
    return page(c, { notice: { tone: "danger", text: destinationTexts.testFailed, lines: problems } });
  });

  app.get("/settings/export", (c) => {
    const text = watcher.exportConfig({ credentials: c.req.query("credentials") === "1" });
    return c.body(text, 200, {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${EXPORT_NAME}"`,
      "cache-control": "no-store",
    });
  });

  app.post("/settings/import", async (c) => {
    const body = await c.req.parseBody({ all: true });
    const upload = body["file"];
    const file = Array.isArray(upload) ? upload.find((item) => item instanceof File) : upload;
    const fromFile = file instanceof File && file.size > 0 ? await file.text() : "";
    const text = fromFile !== "" ? fromFile : bodyText(body, "config");
    if (text.trim() === "") return page(c, { status: 400, notice: { tone: "danger", text: ui.backup.empty } });
    const result = await watcher.importConfig(text);
    if (result.ok) return page(c, { notice: { tone: "success", text: ui.backup.imported } });
    return page(c, { status: 400, notice: { tone: "danger", text: ui.backup.failed, lines: issueLines(result.issues, copy.validation) } });
  });
}
