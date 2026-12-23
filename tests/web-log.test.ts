import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStore } from "../src/store.js";
import { createApp } from "../src/web/app.js";
import { createHarness, type Harness } from "./support/harness.js";
import { scriptTags, askingFor } from "./support/web.js";

const publicDir = fileURLToPath(new URL("../src/web/public/", import.meta.url));
const assetsDir = fileURLToPath(new URL("../assets/", import.meta.url));

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

async function app(options: { tick?: boolean } = {}) {
  const config = await harness.seed();
  const watcher = await harness.watcher();
  if (options.tick !== false) await watcher.tick();
  const instance = askingFor(await createApp({ watcher, version: "v2026.10.1", dataDir: harness.dataDir, env: {}, now: () => harness.now(), publicDir, assetsDir }), "it");
  return { instance, watcher, huntId: config.hunts[0]?.id ?? "" };
}

const rows = (html: string) => [...html.matchAll(/<time /g)].length;
const badge = (label: string) => new RegExp(`<span class="[^"]*">${label}</span>`);

describe("log page", () => {
  it("lists the events with Italian labels and a link to the showing, without the rounds", async () => {
    const { instance, huntId } = await app();

    const response = await instance.request("/log");
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain("Nuovo spettacolo");
    expect(html).not.toMatch(badge("Giro"));
    expect(html).toContain("Dune IMAX Verona");
    expect(html).toContain(`/showings/5116-575978?hunt=${huntId}`);
    expect(html).not.toContain("Nessun evento.");
  });

  it("filters by kind and by hunt", async () => {
    const { instance, huntId } = await app();

    const byKind = await (await instance.request("/log?kind=newShowing")).text();
    const rounds = await (await instance.request("/log?kind=round")).text();
    const byHunt = await (await instance.request(`/log?hunt=${huntId}`)).text();
    const otherHunt = await (await instance.request("/log?hunt=zzzzzzzz")).text();

    expect(byKind).toContain("Nuovo spettacolo");
    expect(byKind).not.toMatch(badge("Giro"));
    expect(rows(byKind)).toBeGreaterThan(0);
    expect(rows(byHunt)).toBeGreaterThan(0);
    expect(byHunt).not.toMatch(badge("Giro"));
    expect(rounds).toMatch(badge("Giro"));
    expect(rounds).not.toMatch(badge("Nuovo spettacolo"));
    expect(otherHunt).toContain("Nessun evento.");
  });

  it("says what the number of a round counts", async () => {
    const { instance } = await app({ tick: false });
    const store = createStore(harness.dataDir);
    for (const [kind, detail] of [["round", "0"], ["round", "1"], ["round", "12"], ["round", "ok"], ["unknownSeatType", "7"]]) {
      await store.appendLine("events.jsonl", JSON.stringify({ t: harness.now(), huntId: null, kind, key: null, detail }));
    }

    const rounds = await (await instance.request("/log?kind=round")).text();
    const events = await (await instance.request("/log")).text();
    const details = (html: string) => [...html.matchAll(/wrap-anywhere">([^<]*)</g)].map((match) => match[1]);

    expect(details(rounds)).toEqual(["ok", "12 spettacoli", "1 spettacolo", "0 spettacoli"]);
    expect(details(events)).toEqual(["7"]);
  });

  it("splits the events by day, fifty per page, and keeps the filters from page to page", async () => {
    const { instance, huntId } = await app({ tick: false });
    const store = createStore(harness.dataDir);
    for (let index = 0; index < 120; index += 1) {
      await store.appendLine("events.jsonl", JSON.stringify({ t: harness.now() + index * 30 * 60_000, huntId, kind: "moved", key: null, detail: `evento ${index}` }));
    }

    const first = await (await instance.request(`/log?hunt=${huntId}&kind=moved`)).text();
    const last = await (await instance.request(`/log?hunt=${huntId}&kind=moved&page=3`)).text();
    const beyond = await (await instance.request("/log?page=99")).text();
    const nonsense = await (await instance.request("/log?page=x")).text();

    expect(rows(first)).toBe(50);
    expect(first).toContain("evento 119");
    expect([...first.matchAll(/<h2 /g)].length).toBeGreaterThan(1);
    expect(first).toContain(`href="/log?hunt=${huntId}&amp;kind=moved&amp;page=2"`);
    expect(first).toContain("1 di 3");
    expect(first).not.toContain("Più recenti");
    expect(rows(last)).toBe(20);
    expect(last).toContain("evento 0");
    expect(last).not.toContain("Meno recenti");
    expect(beyond).toContain("3 di 3");
    expect(nonsense).toContain("1 di 3");
  });

  it("shows the empty state before any round", async () => {
    const { instance } = await app({ tick: false });

    const html = await (await instance.request("/log")).text();

    expect(html).toContain("Nessun evento.");
  });

  it("keeps the raw kind when it has no label, and escapes the detail", async () => {
    const { instance } = await app({ tick: false });
    const store = createStore(harness.dataDir);
    await store.appendLine("events.jsonl", JSON.stringify({ t: harness.now(), huntId: null, kind: "strange", key: null, detail: "<b>x</b>" }));

    const html = await (await instance.request("/log")).text();

    expect(html).toContain("strange");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("has a nonce on each script and no inline style", async () => {
    const { instance } = await app();

    const response = await instance.request("/log");
    const html = await response.text();
    const nonce = /'nonce-([^']+)'/.exec(response.headers.get("content-security-policy") ?? "")?.[1] ?? "";

    expect(html).not.toContain("style=");
    expect(scriptTags(html).every((tag) => tag.includes(`nonce="${nonce}"`))).toBe(true);
  });
});
