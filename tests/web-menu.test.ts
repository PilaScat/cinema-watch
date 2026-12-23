import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp, PERFORMANCE, post } from "./support/web.js";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

function menuOf(html: string): Array<[label: string, href: string, current: boolean]> {
  const nav = /<nav aria-label="Navigazione principale"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
  return [...nav.matchAll(/<a href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g)].map((link) => [(link[3] ?? "").replaceAll(/<svg[\s\S]*?<\/svg>/g, "").trim(), link[1] ?? "", (link[2] ?? "").includes('aria-current="page"')]);
}

const currentOf = (html: string): string[] => menuOf(html).flatMap(([label, , current]) => (current ? [label] : []));
const beforeTitle = (html: string): string => html.slice(html.indexOf("<main"), html.indexOf("<h1"));

describe("main menu", () => {
  it("has four entries, and the log is reached from the hunts", async () => {
    const { instance, huntId } = await createWebApp(harness);

    const home = await (await instance.request("/")).text();
    const hunt = await (await instance.request(`/hunts/${huntId}`)).text();

    expect(menuOf(home)).toEqual([
      ["Cacce", "/", true],
      ["Cinema", "/theatres", false],
      ["Biglietti", "/tickets", false],
      ["Impostazioni", "/settings", false],
    ]);
    expect(home).toContain('<a href="/log"');
    expect(hunt).toContain(`<a href="/log?hunt=${huntId}"`);
  });

  it("marks the entry a page belongs to", async () => {
    const { instance } = await createWebApp(harness);
    const current = async (path: string): Promise<string[]> => currentOf(await (await instance.request(path)).text());

    expect(await current("/log")).toEqual(["Cacce"]);
    expect(await current("/theatres")).toEqual(["Cinema"]);
    expect(await current("/tickets")).toEqual(["Biglietti"]);
    expect(await current("/settings")).toEqual(["Impostazioni"]);
    expect(await current("/nowhere")).toEqual([]);
  });

  it("is missing from the sign-in page, and back once signed in", async () => {
    const { instance } = await createWebApp(harness, { env: { UI_PASSWORD: "segreta-lunga" } });

    const login = await (await instance.request("/login")).text();
    const wrong = await (await instance.request("/login", post({ password: "no" }))).text();
    const signedIn = await instance.request("/login", post({ password: "segreta-lunga" }));
    const cookie = (signedIn.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const home = await (await instance.request("/", { headers: { cookie } })).text();

    expect(menuOf(login)).toEqual([]);
    expect(menuOf(wrong)).toEqual([]);
    expect(menuOf(home)).toHaveLength(4);
  });
});

describe("way back", () => {
  it("stands above the title on every page below a menu entry", async () => {
    const { instance, huntId } = await createWebApp(harness);
    const pages: Array<[path: string, back: string]> = [
      ["/log", "/"],
      [`/log?hunt=${huntId}`, `/hunts/${huntId}`],
      ["/log?hunt=nowhere1", "/"],
      ["/hunts/new", "/"],
      [`/hunts/${huntId}`, "/"],
      [`/hunts/${huntId}/zone?performance=${PERFORMANCE}`, `/hunts/${huntId}`],
      ["/theatres/uci-cinemas-verona", "/theatres"],
      ["/theatres/uci-cinemas-verona/movies/dune-parte-tre", "/theatres/uci-cinemas-verona"],
      [`/showings/${PERFORMANCE}?hunt=${huntId}`, `/hunts/${huntId}#showings`],
      [`/showings/${PERFORMANCE}`, "/theatres"],
      ["/tickets/new", "/tickets"],
    ];

    for (const [path, back] of pages) {
      const html = await (await instance.request(path)).text();
      expect(beforeTitle(html), path).toContain(`<a href="${back}"`);
      expect(beforeTitle(html), path).toContain("Indietro");
    }
  });
});

describe("appearance", () => {
  it("offers theme and language in the settings alone", async () => {
    const { instance } = await createWebApp(harness);

    const settings = await (await instance.request("/settings")).text();
    const home = await (await instance.request("/")).text();

    expect([...settings.matchAll(/data-theme-choice="(\w+)"/g)].map((match) => match[1])).toEqual(["light", "dark", "system"]);
    expect(settings).toContain('action="/language"');
    expect(home).not.toContain("data-theme-choice");
    expect(home).not.toContain('action="/language"');
  });
});
