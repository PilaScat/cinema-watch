import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addressId } from "../src/apprise-address.js";
import type { Config } from "../src/model.js";
import { FAKE_TOKEN } from "./support/fake-world.js";
import { createHarness, PRIMARY, type Harness } from "./support/harness.js";
import { askingFor, createWebApp, scriptTags, signedInApp, testPath } from "./support/web.js";

const publicDir = fileURLToPath(new URL("../src/web/public/", import.meta.url));
const assetsDir = fileURLToPath(new URL("../assets/", import.meta.url));
const ORIGIN = "http://localhost";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

async function app(env: NodeJS.ProcessEnv = {}) {
  const config = await harness.seed();
  const watcher = await harness.watcher();
  const instance = askingFor(await signedInApp({ watcher, version: "v2026.10.1", dataDir: harness.dataDir, env, now: () => harness.now(), publicDir, assetsDir }), "it");
  return { instance, watcher, config };
}

function post(entries: Record<string, string> = {}, headers: Record<string, string> = { origin: ORIGIN }) {
  return { method: "POST", body: new URLSearchParams(entries), headers: { "content-type": "application/x-www-form-urlencoded", ...headers } };
}

function settingsForm(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    publicUrl: "",
    interval: "5",
    quietFrom: "",
    quietTo: "",
    digestEnabled: "1",
    digestTime: "20:00",
    albumSize: "3",
    threshold: "10",
    sellableTypes: "STANDARD",
    zoneFrom: "",
    zoneTo: "",
    zoneCenter: "",
    ...overrides,
  };
}

function multipart(fields: Record<string, string | File>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return { method: "POST", body, headers: { origin: ORIGIN } };
}

describe("settings page", () => {
  it("never writes an address in the page, only its service and its last characters", async () => {
    const { instance } = await app();

    const response = await instance.request("/settings");
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).not.toContain(FAKE_TOKEN);
    expect(html).toMatch(/<label for="destinationName-\w+"[^>]*><span class="sr-only">Nome <\/span>Telegram …4242<\/label>/);
    expect(html).toMatch(/<textarea[^>]*name="destinations"[^>]*><\/textarea>/);
  });

  it("is in five groups with an index, one form for what is saved and the theme and the backup outside it", async () => {
    const { instance } = await app();

    const html = await (await instance.request("/settings")).text();
    const index = /<nav aria-label="Sezioni delle impostazioni"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? "";
    const anchors = [...index.matchAll(/href="#(\w+)"/g)].map((match) => match[1] ?? "");
    const form = /<form method="post" action="\/settings" [^>]*>(.*?)<\/form>/s.exec(html)?.[1] ?? "";

    expect(anchors).toEqual(["alerts", "hunts", "cinemas", "tickets", "app"]);
    for (const anchor of anchors) expect(html).toContain(`<section id="${anchor}"`);
    expect(form).toContain('id="wallet"');
    expect([...form.matchAll(/<button(?![^>]*type="button")(?![^>]* form=)[^>]*>/g)]).toHaveLength(1);
    expect(form.trimEnd()).toMatch(/<span data-label(="[^"]*")?>Salva<\/span><\/button><\/div>$/);
    expect(form).not.toContain('id="appearance"');
    expect(html.indexOf('id="appearance"')).toBeLessThan(html.indexOf('action="/settings/import"'));
  });

  it("shows a destination with its own delete, ticked again after an error", async () => {
    const { instance } = await app();

    const before = await (await instance.request("/settings")).text();
    const refused = await (await instance.request("/settings", post(settingsForm({ removeDestination: addressId(PRIMARY), albumSize: "0" })))).text();
    const box = (html: string) => /<input type="checkbox" name="removeDestination"[^>]*>/.exec(html)?.[0] ?? "";

    expect(before).toMatch(/name="destinationName-\w+" value="Telegram" required/);
    expect(before).toMatch(/<label[^>]*><input type="checkbox" name="removeDestination".*?>Elimina<\/span>.*?>Annulla<\/span><span class="sr-only">Telegram<\/span><\/label>/s);
    expect(box(before)).not.toContain("checked");
    expect(box(refused)).toContain("checked");
    expect(refused).toContain("Si elimina al salvataggio");
  });

  it("keeps the destinations when the field stays empty and saves the other values", async () => {
    const { instance, watcher } = await app();

    const response = await instance.request(
      "/settings",
      post(settingsForm({ interval: "9", albumSize: "4", quietFrom: "23:00", quietTo: "07:00", sellableTypes: "STANDARD, COMFORT", publicUrl: "https://cw.example.org" })),
    );
    const settings = watcher.config().settings;

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/settings?saved=1");
    expect(settings.notifications).toEqual([PRIMARY]);
    expect(settings.defaultIntervalMinutes).toBe(9);
    expect(settings.albumSize).toBe(4);
    expect(settings.quietHours).toEqual({ from: "23:00", to: "07:00" });
    expect(settings.sellableTypes).toEqual(["STANDARD", "COMFORT"]);
    expect(settings.publicUrl).toBe("https://cw.example.org");
    expect(await (await instance.request("/settings?saved=1")).text()).toContain("Impostazioni salvate.");
  });

  it("adds destinations and deletes the chosen ones", async () => {
    const { instance, watcher } = await app();

    await instance.request("/settings", post(settingsForm({ destinationName: "Casa", destinations: `ntfy://home\n${PRIMARY}` })));
    const added = watcher.config().settings.notifications;
    await instance.request("/settings", post(settingsForm({ removeDestination: addressId(PRIMARY) })));

    expect(added).toEqual([PRIMARY, "ntfy://home"]);
    expect(watcher.config().settings.notifications).toEqual(["ntfy://home"]);
  });

  it("shows each error next to its field and keeps the typed values", async () => {
    const { instance, watcher } = await app();

    const response = await instance.request("/settings", post(settingsForm({ albumSize: "0", interval: "12", destinationName: "Casa", destinations: "not-an-address", quietFrom: "22:00" })));
    const html = await response.text();

    expect(response.status).toBe(400);
    expect(html).toContain("intero da 1 a 10");
    expect(html).toContain("un indirizzo del tipo ntfy://argomento, senza spazi");
    expect(html).toContain("formato HH:MM");
    expect(html).toMatch(/name="albumSize"[^>]*value="0"/);
    expect(html).toMatch(/name="interval"[^>]*value="12"/);
    expect(html).toMatch(/name="destinationName"[^>]*value="Casa"/);
    expect(html).not.toContain("not-an-address");
    expect(watcher.config().settings.albumSize).toBe(3);
    expect(watcher.config().settings.notifications).toEqual([PRIMARY]);
  });

  it("changes the default zone only when its numbers are filled", async () => {
    const { instance, watcher } = await app();
    const before = watcher.config().settings.defaultZone;

    await instance.request("/settings", post(settingsForm()));
    const kept = watcher.config().settings.defaultZone;
    await instance.request("/settings", post(settingsForm({ zoneFrom: "20", zoneTo: "90", zoneCenter: "70" })));

    expect(kept).toEqual(before);
    expect(watcher.config().settings.defaultZone).toEqual({ kind: "relative", rowsFromPercent: 20, rowsToPercent: 90, centerPercent: 70 });
  });
});

describe("test message", () => {
  it("sends the test message and shows the outcome", async () => {
    const { instance } = await app();

    const response = await instance.request(testPath(PRIMARY), post());
    const page = await (await instance.request(response.headers.get("location") ?? "")).text();

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/settings?test=ok");
    expect(harness.world.sent.map((call) => call.address)).toEqual([PRIMARY]);
    expect(harness.world.sent[0]?.text).toContain("Prova di cinema-watch");
    expect(page).toContain("Messaggio di prova inviato.");
  });

  it("says in the page why it failed, without the address", async () => {
    const { instance } = await app();
    harness.world.refuse();

    const page = await (await instance.request(testPath(PRIMARY), post())).text();

    expect(page).toContain("Invio della prova non riuscito.");
    expect(page).toContain("Telegram: Failed to send to ***: refused");
    expect(page).not.toContain(FAKE_TOKEN);
  });

  it("reports a failure without a destination", async () => {
    const { instance } = await app();
    await instance.request("/settings", post(settingsForm({ removeDestination: addressId(PRIMARY) })));

    const page = await (await instance.request(testPath(PRIMARY), post())).text();

    expect(page).toContain("Invio della prova non riuscito.");
    expect(page).toContain("Nessuna destinazione");
  });
});

describe("names of the destinations", () => {
  const nameField = (address: string): string => `destinationName-${addressId(address)}`;

  it("are saved with the address, numbered when several are added together, and changed later", async () => {
    const { instance, watcher } = await app();
    const names = () => watcher.destinationViews(watcher.config().settings.notifications).map((view) => view.name);

    await instance.request("/settings", post(settingsForm({ destinationName: "Famiglia", destinations: "ntfy://one ntfy://two" })));
    const added = names();
    await instance.request("/settings", post(settingsForm({ [nameField(PRIMARY)]: "Filippo", [nameField("ntfy://one")]: "Famiglia" })));

    expect(added).toEqual(["Telegram", "Famiglia", "Famiglia 2"]);
    expect(names()).toEqual(["Filippo", "Famiglia", "Famiglia 2"]);
  });

  it.each([
    ["a new address without a name", { destinations: "ntfy://home" }, "Manca il nome"],
    ["a name without an address", { destinationName: "Casa" }, "Manca l&#39;indirizzo"],
    ["a saved destination without its name", { [nameField(PRIMARY)]: " " }, "Manca il nome"],
  ])("are refused with %s", async (_case, fields, message) => {
    const { instance, watcher } = await app();

    const response = await instance.request("/settings", post(settingsForm({ ...fields, albumSize: "7" })));
    const html = await response.text();

    expect(response.status).toBe(400);
    expect(html).toContain(message);
    expect(watcher.config().settings.notifications).toEqual([PRIMARY]);
    expect(watcher.config().settings.albumSize).toBe(3);
  });

  it("do not matter for a destination that is being deleted", async () => {
    const { instance, watcher } = await app();

    const response = await instance.request("/settings", post(settingsForm({ [nameField(PRIMARY)]: "", removeDestination: addressId(PRIMARY) })));

    expect(response.status).toBe(303);
    expect(watcher.config().settings.notifications).toEqual([]);
  });

  it("are written in the page as text", async () => {
    const { instance } = await app();

    await instance.request("/settings", post(settingsForm({ [nameField(PRIMARY)]: '"><img src=x>' })));

    expect(await (await instance.request("/settings")).text()).not.toContain("<img src=x>");
  });
});

describe("a destination that does not receive", () => {
  it("is named on the home and in the settings until a message arrives", async () => {
    const { instance } = await app();
    harness.world.refuse();
    const asked = await instance.request(testPath(PRIMARY), { ...post(), headers: { origin: ORIGIN, accept: "application/json" } });
    const [home, settings] = await Promise.all(["/", "/settings"].map(async (path) => (await instance.request(path)).text()));
    harness.world.accept();
    harness.advance(31_000);
    const again = await instance.request(testPath(PRIMARY), { ...post(), headers: { origin: ORIGIN, accept: "application/json" } });

    expect(await asked.json()).toEqual({ ok: false, text: "Telegram: Failed to send to ***: refused" });
    expect(home).toContain('Telegram non riceve da mar 01/12 11:00: Failed to send to ***: refused. <a href="/settings#alerts"');
    expect(settings).toContain("Non riceve da mar 01/12 11:00: Failed to send to ***: refused");
    expect(await again.json()).toEqual({ ok: true, text: "Messaggio di prova inviato." });
    expect(await (await instance.request("/")).text()).not.toContain("non riceve");
  });
});

describe("export and import", () => {
  const WALLET = { issuerId: "3388000000022222222", clientEmail: "cw@example.iam.gserviceaccount.com", privateKey: "-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----\n" };

  async function exported(credentials: "0" | "1") {
    const { instance } = await createWebApp(harness, { mutate: (config) => (config.settings.wallet = WALLET) });
    const response = await instance.request(`/settings/export?credentials=${credentials}`);
    const page = await (await instance.request("/settings")).text();
    return { response, page, config: JSON.parse(await response.text()) as Config };
  }

  it("exports without credentials by default and with them on request", async () => {
    const without = await exported("0");
    const complete = await exported("1");

    expect(without.response.headers.get("content-disposition")).toBe('attachment; filename="cinema-watch-config.json"');
    expect(without.response.headers.get("content-type")).toContain("application/json");
    expect([without.config.settings.notifications, without.config.settings.wallet]).toEqual([[], null]);
    expect([complete.config.settings.notifications, complete.config.settings.wallet]).toEqual([[PRIMARY], WALLET]);
    expect(without.config.hunts).toHaveLength(1);
    expect(complete.page).toContain('href="/settings/export?credentials=1"');
  });

  it("imports a valid configuration from the text area", async () => {
    const { instance, watcher, config } = await app();
    const next = structuredClone(config);
    next.settings.albumSize = 7;
    next.settings.notifications = [];

    const response = await instance.request("/settings/import", multipart({ config: JSON.stringify(next) }));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain("Configurazione importata.");
    expect(watcher.config().settings.albumSize).toBe(7);
    expect(watcher.config().settings.notifications).toEqual([PRIMARY]);
  });

  it("imports a valid configuration from a file", async () => {
    const { instance, watcher, config } = await app();
    const next = structuredClone(config);
    next.hunts = [];

    const response = await instance.request(
      "/settings/import",
      multipart({ config: "", file: new File([JSON.stringify(next)], "config.json", { type: "application/json" }) }),
    );

    expect(response.status).toBe(200);
    expect(watcher.config().hunts).toEqual([]);
  });

  it("explains why an invalid import is refused and changes nothing", async () => {
    const { instance, watcher, config } = await app();
    const broken = structuredClone(config);
    broken.settings.albumSize = 0;

    const invalid = await instance.request("/settings/import", multipart({ config: JSON.stringify(broken) }));
    const notJson = await instance.request("/settings/import", multipart({ config: "{" }));
    const empty = await instance.request("/settings/import", multipart({ config: "  " }));

    expect(invalid.status).toBe(400);
    expect(await invalid.text()).toContain("settings.albumSize: intero da 1 a 10");
    expect(await notJson.text()).toContain("JSON non valido");
    expect(empty.status).toBe(400);
    expect(watcher.config().settings.albumSize).toBe(3);
  });
});

describe("settings page in general", () => {
  it("has a nonce on each script and no inline style", async () => {
    const { instance } = await app();

    const response = await instance.request("/settings");
    const html = await response.text();
    const nonce = /'nonce-([^']+)'/.exec(response.headers.get("content-security-policy") ?? "")?.[1] ?? "";

    expect(html).not.toContain("style=");
    expect(nonce).not.toBe("");
    expect(scriptTags(html).every((tag) => tag.includes(`nonce="${nonce}"`))).toBe(true);
  });

  it("refuses posts without the right origin", async () => {
    const { instance, watcher } = await app();

    const statuses = await Promise.all(["/settings", testPath(PRIMARY), "/settings/import"].map(async (path) => (await instance.request(path, post(settingsForm(), {}))).status));

    expect(statuses).toEqual([403, 403, 403]);
    expect(harness.world.sent).toEqual([]);
    expect(watcher.config().settings.notifications).toEqual([PRIMARY]);
  });
});

describe("destinations from the environment", () => {
  const noDestinations = (config: Config): void => {
    config.settings.notifications = [];
  };

  it.each([
    ["APPRISE_URLS", { APPRISE_URLS: "ntfy://my-topic" }, "ntfy …opic, da APPRISE_URLS"],
    ["TELEGRAM_TOKEN", { TELEGRAM_TOKEN: FAKE_TOKEN, TELEGRAM_CHAT_ID: "-100777" }, "Telegram …0777, da TELEGRAM_TOKEN"],
  ])("are listed as fixed when they come from %s", async (_variable, env, line) => {
    const { instance } = await createWebApp(harness, { env, mutate: noDestinations });

    const html = await (await instance.request("/settings")).text();

    expect(html).toContain(line);
    expect(html).toContain("Un valore qui lo sostituisce");
    expect(html).not.toContain("removeDestination");
    expect(html).not.toContain(FAKE_TOKEN);
    expect(html).not.toContain("my-topic");
  });

  it("are left out when the UI has its own", async () => {
    const { instance } = await createWebApp(harness, { env: { APPRISE_URLS: "ntfy://my-topic" } });

    const html = await (await instance.request("/settings")).text();

    expect(html).toContain("Telegram …4242</label>");
    expect(html).not.toContain("APPRISE_URLS");
  });

  it("are not there without variables either", async () => {
    const { instance } = await createWebApp(harness, { mutate: noDestinations });

    const html = await (await instance.request("/settings")).text();

    expect(html).toContain("Uno per riga, ad esempio ntfy://argomento");
    expect(html).not.toContain("removeDestination");
  });
});

describe("home and radius", () => {
  it("saves home pasted as latitude, longitude and the radius, and shows them back", async () => {
    const { instance, watcher } = await app();

    const response = await instance.request("/settings", post(settingsForm({ home: " 45.4384,10.9916 ", radiusKm: "60" })));
    const page = await (await instance.request("/settings")).text();

    expect(response.status).toBe(303);
    expect(watcher.config().settings.home).toEqual({ lat: 45.4384, lon: 10.9916 });
    expect(watcher.config().settings.radiusKm).toBe(60);
    expect(page).toMatch(/name="home"[^>]*value="45.4384, 10.9916"/);
    expect(page).toMatch(/name="radiusKm"[^>]*value="60"/);
  });

  it("clears home and radius when the fields are empty", async () => {
    const { instance, watcher } = await app();
    await instance.request("/settings", post(settingsForm({ home: "45.4384, 10.9916", radiusKm: "60" })));

    await instance.request("/settings", post(settingsForm({ home: "", radiusKm: "" })));

    expect(watcher.config().settings.home).toBeNull();
    expect(watcher.config().settings.radiusKm).toBeNull();
  });

  it("refuses a home that is not two coordinates and keeps the old one", async () => {
    const { instance, watcher } = await app();

    const notNumbers = await instance.request("/settings", post(settingsForm({ home: "via Roma 1, Verona" })));
    const outOfRange = await instance.request("/settings", post(settingsForm({ home: "95, 10" })));
    const html = await outOfRange.text();

    expect(notNumbers.status).toBe(400);
    expect(outOfRange.status).toBe(400);
    expect(html).toContain("latitudine da -90 a 90");
    expect(watcher.config().settings.home).toBeNull();
  });

  it("offers the browser position button only through a page script", async () => {
    const { instance } = await app();

    const html = await (await instance.request("/settings")).text();

    expect(html).toContain('data-home-picker');
    expect(html).toMatch(/src="\/assets\/home-picker\.js\?v=[0-9a-f]{12}"/);
  });
});

describe("18Tickets cinemas", () => {
  it("saves the added cinemas from addresses or links, without repeats, and shows them back", async () => {
    const { instance, watcher } = await app();

    const response = await instance.request("/settings", post(settingsForm({ t18Hosts: "Vittoria.18tickets.it, https://splendorbari.18tickets.it/, vittoria.18tickets.it" })));
    const page = await (await instance.request("/settings")).text();

    expect(response.status).toBe(303);
    expect(watcher.config().settings.t18Hosts).toEqual(["vittoria.18tickets.it", "splendorbari.18tickets.it"]);
    expect(page).toMatch(/name="t18Hosts"[^>]*value="vittoria.18tickets.it, splendorbari.18tickets.it"/);
    expect(page).toContain("Cinema 18Tickets");
  });

  it("refuses an address outside 18Tickets next to its field", async () => {
    const { instance, watcher } = await app();

    const response = await instance.request("/settings", post(settingsForm({ t18Hosts: "cinema.example.com" })));

    expect(response.status).toBe(400);
    expect(await response.text()).toContain("indirizzi del tipo nomecinema.18tickets.it");
    expect(watcher.config().settings.t18Hosts).toEqual([]);
  });
});
