import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp, ORIGIN, post } from "./support/web.js";

const VERONA = "uci-cinemas-verona";
const AREZZO = "uci-cinemas-arezzo";
const HOME = { lat: 45.4384, lon: 10.9916 };

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

type Instance = Awaited<ReturnType<typeof createWebApp>>["instance"];

function sections(html: string): Array<{ title: string; slugs: string[]; starred: string[] }> {
  return html
    .split(/<section class="mb-6">|<details/)
    .slice(1)
    .map((section) => ({
      title: /<(?:h2|summary)[^>]*>([^<(]*?) ?(?:\(\d+\))?</.exec(section)?.[1] ?? "",
      slugs: [...section.matchAll(/<a href="\/theatres\/([a-z0-9-]+)["?]/g)].map((match) => match[1] ?? ""),
      starred: [...section.matchAll(/action="\/theatres\/([a-z0-9-]+)\/unfavourite/g)].map((match) => match[1] ?? ""),
    }));
}

async function list(instance: Instance, path = "/theatres"): Promise<ReturnType<typeof sections>> {
  return sections(await (await instance.request(path)).text());
}

describe("favourite cinemas", () => {
  it("come first in the list, by name, and leave their region", async () => {
    const { instance } = await createWebApp(harness);
    const before = await list(instance);
    await instance.request(`/theatres/${VERONA}/favourite`, post());
    await instance.request(`/theatres/${AREZZO}/favourite`, post());

    const after = await list(instance);

    expect(before.map((section) => section.title)).not.toContain("Preferiti");
    expect(after[0]).toEqual({ title: "Preferiti", slugs: [AREZZO, VERONA], starred: [AREZZO, VERONA] });
    expect(after.slice(1).flatMap((section) => [...section.slugs, ...section.starred])).not.toContain(VERONA);
    expect(after.flatMap((section) => section.slugs).sort()).toEqual(before.flatMap((section) => section.slugs).sort());
  });

  it("come first from the nearest to home, even beyond the distance", async () => {
    const { instance } = await createWebApp(harness, {
      mutate: (config) => {
        config.settings.home = HOME;
        config.settings.radiusKm = 20;
        config.settings.favouriteTheatres = [AREZZO, VERONA];
      },
    });

    const [first, ...rest] = await list(instance);

    expect(first).toEqual({ title: "Preferiti", slugs: [VERONA, AREZZO], starred: [VERONA, AREZZO] });
    expect(rest.flatMap((section) => section.slugs)).not.toContain(AREZZO);
  });

  it("go back to their place when taken off, and the page keeps the filter", async () => {
    const { instance, watcher } = await createWebApp(harness);
    const added = await instance.request(`/theatres/${VERONA}/favourite?from=${encodeURIComponent("/theatres?q=verona&all=1")}`, post());
    const saved = watcher.config().settings.favouriteTheatres;
    const removed = await instance.request(`/theatres/${VERONA}/unfavourite?from=${encodeURIComponent("/theatres?q=verona")}`, post());

    expect([added.status, added.headers.get("location"), saved]).toEqual([303, "/theatres?q=verona&all=1", [VERONA]]);
    expect([removed.status, removed.headers.get("location"), watcher.config().settings.favouriteTheatres]).toEqual([303, "/theatres?q=verona", []]);
    expect((await list(instance)).map((section) => section.title)).not.toContain("Preferiti");
  });

  it("send the filter of the list along with the star", async () => {
    const { instance } = await createWebApp(harness);
    const html = await (await instance.request("/theatres?q=verona")).text();

    expect(html).toContain(`action="/theatres/${VERONA}/favourite?from=${encodeURIComponent("/theatres?q=verona")}"`);
    expect(html).toContain('aria-label="Aggiungi ai preferiti"');
  });

  it("are counted once, and two quick choices are both kept", async () => {
    const { instance, watcher } = await createWebApp(harness);
    await Promise.all([VERONA, AREZZO, VERONA].map(async (slug) => instance.request(`/theatres/${slug}/favourite`, post())));

    expect([...watcher.config().settings.favouriteTheatres].sort()).toEqual([AREZZO, VERONA]);
  });

  it("accept only a cinema of the list", async () => {
    const { instance, watcher } = await createWebApp(harness);
    const response = await instance.request("/theatres/uci-cinemas-nowhere/favourite", post());

    expect([response.status, watcher.config().settings.favouriteTheatres]).toEqual([404, []]);
  });

  it("stay after saving the settings", async () => {
    const { instance, watcher } = await createWebApp(harness);
    await instance.request(`/theatres/${VERONA}/favourite`, post());
    const form = await (await instance.request("/settings")).text();
    const fields = [...form.matchAll(/<input[^>]*name="([^"]+)"[^>]*>/g)].filter(([tag]) => !/type="(checkbox|radio|file)"/.test(tag)).map(([tag, name]): [string, string] => [name ?? "", /value="([^"]*)"/.exec(tag)?.[1] ?? ""]);
    const saved = await instance.request("/settings", post([...fields, ["language", "it"], ["zoneKind", "relative"]]));

    expect(saved.status).toBe(303);
    expect(watcher.config().settings.favouriteTheatres).toEqual([VERONA]);
  });

  it("are answered without a page to a script, and go back to the list without one", async () => {
    const { instance, watcher } = await createWebApp(harness);
    const quiet = await instance.request(`/theatres/${VERONA}/favourite`, post([], { origin: ORIGIN, accept: "application/json" }));
    const outside = await instance.request(`/theatres/${VERONA}/unfavourite?from=${encodeURIComponent("//example.com")}`, post());

    expect([quiet.status, await quiet.text()]).toEqual([204, ""]);
    expect([outside.status, outside.headers.get("location")]).toEqual([303, "/theatres"]);
    expect(watcher.config().settings.favouriteTheatres).toEqual([]);
  });

  it("can be chosen from the page of the cinema", async () => {
    const { instance } = await createWebApp(harness);
    const before = await (await instance.request(`/theatres/${VERONA}`)).text();
    const saved = await instance.request(`/theatres/${VERONA}/favourite?from=${encodeURIComponent(`/theatres/${VERONA}`)}`, post());
    const after = await (await instance.request(saved.headers.get("location") ?? "")).text();

    expect(before).toContain('aria-label="Aggiungi ai preferiti"');
    expect(after).toContain('aria-label="Togli dai preferiti"');
  });
});
