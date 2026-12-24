import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Config } from "../src/model.js";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp, ORIGIN, post } from "./support/web.js";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

const phone = () => harness.world.phone;
const json = (body: unknown, origin = ORIGIN) => ({ method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", origin } });
const withoutAddresses = (config: Config) => {
  config.settings.notifications = [];
};

async function app(mutate: (config: Config) => void = withoutAddresses) {
  const { instance, watcher, huntId } = await createWebApp(harness, { mutate });
  const page = async (path: string) => (await instance.request(path)).text();
  const add = (extra: object = {}) => instance.request("/devices", json({ name: "Telefono", subscription: phone().subscription(), ...extra }));
  return { instance, watcher, huntId, page, add };
}

describe("adding a device from the settings", () => {
  it("shows it among the destinations, with its service, its test and its deletion", async () => {
    const { instance, watcher, page, add } = await app();
    const before = await page("/");
    const answer = await add({ name: "  Telefono\n" });
    const [device] = watcher.devices.views();
    const html = await page("/settings?device=added");
    const tested = await instance.request(`/destinations/${device?.id ?? ""}/test`, { method: "POST", headers: { origin: ORIGIN, accept: "application/json" } });

    expect(answer.status).toBe(200);
    expect(html).toContain("Dispositivo aggiunto.");
    expect(html).toContain("Dispositivo, tramite Google");
    expect(html).toContain(`name="destinationName-${device?.id ?? ""}" value="Telefono"`);
    expect(html).not.toContain("phone-token");
    expect(tested.status).toBe(200);
    expect(phone().received.map(({ message }) => message.title)).toEqual(["✅ Prova di cinema-watch"]);
    expect(before).toContain("Nessuna destinazione");
    expect(await page("/")).not.toContain("Nessuna destinazione");
  });

  it("counts for Homepage as a destination", async () => {
    const { instance, add } = await app();
    await add();

    expect(await (await instance.request("/api/status")).json()).toMatchObject({ notificationsConfigured: true });
  });

  it("is deleted with the other settings", async () => {
    const { instance, watcher, add } = await app();
    await add();
    const id = watcher.devices.views()[0]?.id ?? "";
    const response = await instance.request("/settings", post({ interval: "5", albumSize: "3", threshold: "10", sellableTypes: "STANDARD", digestTime: "20:00", [`destinationName-${id}`]: "Telefono", removeDestination: id }));

    expect(response.headers.get("location")).toBe("/settings?saved=1");
    expect(watcher.devices.views()).toEqual([]);
  });

  it("offers the device only in the settings, with what it needs", async () => {
    const { page, huntId } = await app();
    const settings = await page("/settings");

    expect(settings).toContain("Aggiungi questo dispositivo");
    expect(settings).toContain("Su iPhone: iOS 16.4 e l&#39;app nella schermata Home.");
    expect(await page(`/hunts/${huntId}/edit`)).not.toContain("Aggiungi questo dispositivo");
  });
});

describe("the requests of the page", () => {
  it("refuse a device without a name, of a strange service or from another site", async () => {
    const { instance, watcher, add } = await app();
    const { keys } = phone().subscription();
    const answers = [
      await add({ name: " " }),
      await add({ subscription: { endpoint: "https://192.168.1.1/x", keys } }),
      await instance.request("/devices", json("nonsense")),
      await instance.request("/devices/state", json({})),
      await instance.request("/devices/renew", json({ endpoint: "x" })),
    ];
    const foreign = await instance.request("/devices", { ...post({ name: "Telefono" }), headers: { "content-type": "text/plain", origin: "https://evil.example" } });

    expect(answers.map(({ status }) => status)).toEqual([400, 400, 400, 400, 400]);
    expect(foreign.status).toBe(403);
    expect(watcher.devices.views()).toEqual([]);
  });

  it("tell the key and the state, and renew a subscription that was replaced", async () => {
    const { instance, watcher, add } = await app();
    await add();
    const id = watcher.devices.views()[0]?.id;
    const { endpoint } = phone().subscription();
    const stateOf = async (address: string) => (await instance.request("/devices/state", json({ endpoint: address }))).json();
    const key = await watcher.devices.key();
    const listening = await stateOf(endpoint);
    const renewed = await instance.request("/devices/renew", json({ endpoint, subscription: phone().subscription("new-token") }));
    const again = await instance.request("/devices/renew", json({ endpoint, subscription: phone().subscription("other") }));

    expect(listening).toEqual({ state: "listening", id, key });
    expect(await stateOf("")).toEqual({ state: "unknown", id: null, key });
    expect([renewed.status, again.status]).toEqual([200, 404]);
    expect(await stateOf(phone().subscription("new-token").endpoint)).toEqual({ state: "listening", id, key });
  });
});

describe("a device whose subscription is over", () => {
  it("is in the warning of every page, with the line that the page takes away after the renewal", async () => {
    const { watcher, page, add } = await app();
    await add();
    phone().gone.add("phone-token");
    await watcher.tick();
    const id = watcher.devices.views()[0]?.id ?? "";
    const home = await page("/");

    expect(home).toMatch(/id="not-receiving"/);
    expect(home).toContain(`<li data-destination-id="${id}">Telefono non riceve da mar 01/12 11:00: iscrizione finita, si rinnova aprendo l&#39;app da quel dispositivo. <a href="/settings#alerts"`);
  });

  it("gives the reason in the language of the page, not of the alerts", async () => {
    const { instance, watcher, add } = await app();
    await add();
    phone().gone.add("phone-token");
    await watcher.tick();
    const inEnglish = async (path: string) => (await instance.request(path, { headers: { "accept-language": "en" } })).text();

    for (const html of [await inEnglish("/"), await inEnglish("/settings")]) {
      expect(html).toContain("subscription over, it renews by opening the app on that device");
      expect(html).not.toContain("iscrizione finita");
    }
  });
});

describe("sw.js", () => {
  it("is served from the root, without signing in and never from the cache", async () => {
    const { instance } = await app();
    const response = await instance.request("/sw.js", { headers: { cookie: "" } });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("javascript");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(await response.text()).toContain("showNotification");
  });

  it("gives the alert a blank icon, next to the one the system already shows", async () => {
    const { instance } = await app();

    expect(await (await instance.request("/sw.js")).text()).toContain('icon: "/assets/icons/blank-192.png"');
  });
});
