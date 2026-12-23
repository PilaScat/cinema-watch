import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp } from "./support/web.js";

const HOME = { lat: 45.4384, lon: 10.9916 };
const VERONA = "uci-cinemas-verona";
const AREZZO = "uci-cinemas-arezzo";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

const backOf = (html: string): string => /<a href="([^"]*)"[^>]*>(?:(?!<\/a>)[\s\S])*Indietro/.exec(html)?.[1] ?? "";
const cinemas = (html: string): string[] => [...html.matchAll(/<li class="flex items-center[^"]*"><a href="\/theatres\/([a-z0-9-]+)/g)].map((match) => match[1] ?? "");

describe("one search for films, cinemas and towns", () => {
  it("keeps the old address of the search, with its parameters", async () => {
    const { instance } = await createWebApp(harness);

    const response = await instance.request("/search?q=dune&movie=dune-parte-tre&all=1");

    expect([response.status, response.headers.get("location")]).toEqual([301, "/theatres?q=dune&movie=dune-parte-tre&all=1"]);
  });

  it("finds the cinemas by the start of the words of name and town", async () => {
    const { instance } = await createWebApp(harness);
    const found = async (query: string) => cinemas(await (await instance.request(`/theatres?q=${encodeURIComponent(query)}`)).text());

    expect(await found("uci verona")).toEqual([VERONA]);
    expect(await found("arez")).toEqual([AREZZO]);
    expect(await found("rezzo")).toEqual([]);
  });

  it("shows cinemas and films together, with the counts at the top", async () => {
    const { instance } = await createWebApp(harness);

    const html = await (await instance.request("/theatres?q=par")).text();

    expect(html).toMatch(/<a href="#cinemas"[^>]*>1 cinema<\/a>/);
    expect(html).toMatch(/<a href="#films"[^>]*>1 film<\/a>/);
    expect(html.indexOf('id="cinemas"')).toBeLessThan(html.indexOf('id="films"'));
  });

  it("does not hide the far cinemas that match", async () => {
    const { instance } = await createWebApp(harness, {
      mutate: (config) => {
        config.settings.home = HOME;
        config.settings.radiusKm = 20;
      },
    });

    const all = await (await instance.request("/theatres")).text();
    const matching = await (await instance.request("/theatres?q=arezzo")).text();

    expect(cinemas(all)).not.toContain(AREZZO);
    expect(cinemas(matching)).toEqual([AREZZO]);
  });

  it("goes back from a cinema to the search it was opened from", async () => {
    const { instance } = await createWebApp(harness);
    const search = "/theatres?q=verona";

    const list = await (await instance.request(search)).text();
    const cinema = await (await instance.request(`/theatres/${VERONA}?from=${encodeURIComponent(search)}`)).text();
    const film = /href="(\/theatres\/uci-cinemas-verona\/movies\/dune-parte-tre[^"]*)"/.exec(cinema)?.[1] ?? "";

    expect(list).toContain(`href="/theatres/${VERONA}?from=${encodeURIComponent(search)}"`);
    expect(backOf(cinema)).toBe(search);
    expect(backOf(await (await instance.request(film)).text())).toBe(`/theatres/${VERONA}?from=${encodeURIComponent(search)}`);
  });

  it("shows only the cinemas of the chosen film, favourites first", async () => {
    const { instance } = await createWebApp(harness, {
      mutate: (config) => {
        config.settings.home = HOME;
        config.settings.favouriteTheatres = [AREZZO];
      },
    });

    const html = await (await instance.request("/theatres?q=par&movie=dune-parte-tre&all=1")).text();

    expect(cinemas(html)[0]).toBe(AREZZO);
    expect(cinemas(html)).toContain(VERONA);
    expect(html).not.toContain('id="films"');
    expect(backOf(html)).toBe("/theatres?q=par");
  });
});

describe("page of a showing", () => {
  it("belongs to the hunts when it is opened from a hunt", async () => {
    const { instance, huntId } = await createWebApp(harness);
    const active = async (path: string) => /<a href="([^"]*)"[^>]*aria-current="page"/.exec(await (await instance.request(path)).text())?.[1];

    expect(await active(`/showings/5116-575978?hunt=${huntId}`)).toBe("/");
    expect(await active("/showings/5116-575978")).toBe("/theatres");
  });
});
