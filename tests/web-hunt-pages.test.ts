import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Config } from "../src/model.js";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp, huntForm, PERFORMANCE, post } from "./support/web.js";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

const changeHunt = (change: Partial<Config["hunts"][number]>) => (config: Config) => {
  Object.assign(config.hunts[0] ?? {}, change);
};

describe("page of a hunt", () => {
  it("has the showings and the commands, and no field to fill in", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness);
    await watcher.tick();

    const html = await (await instance.request(`/hunts/${huntId}`)).text();
    const fields = [...html.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)].map((match) => match[0]);

    expect(html).toContain('id="showings"');
    expect(html).toContain(`<a href="/hunts/${huntId}/edit"`);
    expect(html).toContain("UCI Cinemas Verona · IMAX · dal mar 15/12 al mer 16/12");
    expect(fields).toEqual([]);
  });

  it("keeps the rare commands in the Altro menu", async () => {
    const { instance, huntId } = await createWebApp(harness);

    const html = await (await instance.request(`/hunts/${huntId}`)).text();
    const menu = /<details data-menu[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";

    expect(menu).toContain("Altro");
    expect(menu).toContain(`href="/log?hunt=${huntId}"`);
    expect(menu).toContain("Metti in pausa");
    expect(menu).toContain("Invia situazione");
    expect(menu).toMatch(/data-confirm="Conferma eliminazione"[\s\S]*?Elimina caccia/);
  });

  it("opens the showing from its row, and the seat map below from Anteprima", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness);
    await watcher.tick();

    const html = await (await instance.request(`/hunts/${huntId}`)).text();
    const row = /<li data-preview-row[\s\S]*?<\/li>/.exec(html)?.[0] ?? "";

    expect(row).toMatch(/<a href="\/showings\/5116-\d+\?hunt=[^"]*"/);
    expect(row).toMatch(/<button[^>]*data-preview="\/showings\/5116-\d+\/preview\?hunt=[^"]*"[\s\S]*?Anteprima/);
  });

  it("names the cinema of each showing only when the hunt has more than one", async () => {
    const one = await createWebApp(harness);
    await one.watcher.tick();
    const single = await (await one.instance.request(`/hunts/${one.huntId}`)).text();
    await one.watcher.saveConfig({ ...one.watcher.config(), hunts: one.watcher.config().hunts.map((hunt) => ({ ...hunt, theatres: ["uci-cinemas-verona", "uci-cinemas-milano"] })) });
    const several = await (await one.instance.request(`/hunts/${one.huntId}`)).text();
    const firstRow = (html: string): string => /<li data-preview-row[\s\S]*?<\/li>/.exec(html)?.[0] ?? "";

    expect(firstRow(single)).not.toContain("UCI Cinemas Verona");
    expect(firstRow(several)).toContain("UCI Cinemas Verona");
  });

  it("has one row per hall, with the fixed zone to change or delete after a confirmation", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness, { mutate: changeHunt({ hallZones: { "5116-2": { kind: "absolute", rows: ["F", "G"], seatFrom: 5, seatTo: 16 } } }) });
    await watcher.tick();

    const html = await (await instance.request(`/hunts/${huntId}`)).text();
    const card = html.slice(html.indexOf("Zone per sala"));

    expect([...card.matchAll(/<li /g)]).toHaveLength(1);
    expect(card).toContain("file F, G, posti 5-16");
    expect(card).toMatch(new RegExp(`href="/hunts/${huntId}/zone\\?performance=5116-\\d+"[\\s\\S]*?Modifica`));
    expect(card).toMatch(new RegExp(`action="/hunts/${huntId}/zones/5116-2/delete"[\\s\\S]*?data-confirm="Conferma eliminazione"`));
    expect(card).not.toContain("Fissa zona");
  });
});

describe("pause of a hunt", () => {
  it("stops the rounds, and Riattiva starts them again", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness);

    const paused = await instance.request(`/hunts/${huntId}/pause`, post());
    await watcher.tick();
    const during = await (await instance.request(`/hunts/${huntId}`)).text();
    const home = await (await instance.request("/")).text();
    const ranDuringPause = watcher.state().hunts[huntId]?.lastRun ?? null;
    const resumed = await instance.request(`/hunts/${huntId}/resume`, post());
    await watcher.tick();

    expect(paused.status).toBe(303);
    expect(ranDuringPause).toBeNull();
    expect(during).toContain("In pausa");
    expect(during).toContain(`action="/hunts/${huntId}/resume"`);
    expect(during).not.toContain(`action="/hunts/${huntId}/pause"`);
    expect(home).toContain(`action="/hunts/${huntId}/resume"`);
    expect(resumed.status).toBe(303);
    expect(watcher.config().hunts[0]?.enabled).toBe(true);
    expect(watcher.state().hunts[huntId]?.lastRun?.ok).toBe(true);
  });

  it("with Riattiva also ends the mute of a paused hunt", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness);
    await instance.request(`/hunts/${huntId}/mute`, post());
    await instance.request(`/hunts/${huntId}/pause`, post());

    await instance.request(`/hunts/${huntId}/resume`, post());

    expect(watcher.config().hunts[0]?.enabled).toBe(true);
    expect(watcher.state().hunts[huntId]?.mutedUntil).toBeNull();
  });

  it("is not touched by saving the form", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness, { mutate: changeHunt({ enabled: false }) });

    const form = await (await instance.request(`/hunts/${huntId}/edit`)).text();
    await instance.request(`/hunts/${huntId}`, post(huntForm({ name: "Rinominata" })));

    expect(form).not.toContain('name="enabled"');
    expect(watcher.config().hunts[0]).toMatchObject({ name: "Rinominata", enabled: false });
  });
});

describe("form of a hunt", () => {
  it("answers on its own page, goes back to the hunt and says when it is saved", async () => {
    const { instance, huntId } = await createWebApp(harness);

    const form = await (await instance.request(`/hunts/${huntId}/edit`)).text();
    const saved = await instance.request(`/hunts/${huntId}`, post(huntForm()));
    const page = await (await instance.request(saved.headers.get("location") ?? "")).text();

    expect(form).toContain("<title>Modifica caccia");
    expect(form).toContain(`<a href="/hunts/${huntId}"`);
    expect(saved.headers.get("location")).toBe(`/hunts/${huntId}?saved=1`);
    expect(page).toContain("Caccia salvata.");
    expect((await instance.request("/hunts/zzzzzzzz/edit")).status).toBe(404);
  });

  it("asks cinemas, film, days, seats and alerts in this order, and the name last", async () => {
    const { instance } = await createWebApp(harness);

    const html = await (await instance.request("/hunts/new")).text();
    const places = ['name="theatre"', 'name="movieKind"', 'name="windowKind"', 'name="together"', 'name="notify"', 'name="name"', "Salva"].map((text) => html.indexOf(text, html.indexOf("<form")));

    expect(places.every((place) => place > 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("puts the favourites first and leaves no cinema out, chosen ones that are no longer listed included", async () => {
    const { instance, huntId } = await createWebApp(harness, {
      mutate: (config) => {
        config.settings.favouriteTheatres = ["uci-cinemas-torino-lingotto"];
        changeHunt({ theatres: ["uci-cinemas-verona", "webtic-9999999"] })(config);
      },
    });

    const html = await (await instance.request(`/hunts/${huntId}/edit`)).text();
    const groups = [...html.matchAll(/<details[^>]*data-theatre-group[^>]*><summary[^>]*>([^<]*)<\/summary>/g)].map((match) => match[1] ?? "");
    const checked = [...html.matchAll(/name="theatre" value="([^"]*)" checked/g)].map((match) => match[1]);

    expect(groups[0]).toBe("Preferiti (1)");
    expect(checked.sort()).toEqual(["uci-cinemas-verona", "webtic-9999999"]);
    expect(html.indexOf('value="uci-cinemas-torino-lingotto"')).toBeLessThan(html.indexOf('value="uci-cinemas-verona"'));
  });

  it("shows the chosen cinemas above the list", async () => {
    const { instance } = await createWebApp(harness);

    const html = await (await instance.request("/hunts/new?theatre=uci-cinemas-verona")).text();
    const chosen = /<div data-chosen-theatres[\s\S]*?<\/div>/.exec(html)?.[0] ?? "";

    expect(chosen).toContain('<label for="theatre-uci-cinemas-verona"');
    expect(chosen).toContain("UCI Cinemas Verona");
  });

  it("says that the films come from the first three cinemas only when there are more", async () => {
    const { instance, huntId, watcher } = await createWebApp(harness);
    const limit = async (): Promise<string> => /<p data-movie-limit[^>]*>/.exec(await (await instance.request(`/hunts/${huntId}/edit`)).text())?.[0] ?? "";

    const one = await limit();
    await watcher.saveConfig({ ...watcher.config(), hunts: watcher.config().hunts.map((hunt) => ({ ...hunt, theatres: ["uci-cinemas-verona", "uci-cinemas-milano", "uci-cinemas-roma", "uci-cinemas-bari"] })) });
    const four = await limit();

    expect(one).toContain("hidden");
    expect(four).toContain("<p");
    expect(four).not.toContain("hidden");
  });

  it("closes the rarer settings showing their value, and opens the one with an error", async () => {
    const { instance } = await createWebApp(harness);

    const html = await (await instance.request("/hunts/new")).text();
    const refused = await (await instance.request("/hunts", post(huntForm({ interval: "0" })))).text();
    const section = (page: string, title: string): string => new RegExp(`<details[^>]*><summary[^>]*><span class="font-semibold">${title}[\\s\\S]*?</summary>`).exec(page)?.[0] ?? "";

    expect(section(html, "Lingue")).toContain("Tutte");
    expect(section(html, "Zona buona")).toContain("file 40-85%, centro 60%");
    expect(section(html, "Intervallo")).toContain("5, quello predefinito");
    expect(section(html, "Intervallo")).not.toMatch(/<details[^>]* open/);
    expect(section(refused, "Intervallo")).toMatch(/<details[^>]* open/);
    expect(section(refused, "Lingue")).not.toMatch(/<details[^>]* open/);
  });
});

describe("name of a hunt", () => {
  async function nameOf(change: Record<string, string | string[]>): Promise<string | undefined> {
    const { instance, watcher } = await createWebApp(harness);
    const response = await instance.request("/hunts", post(huntForm({ name: "", ...change })));
    expect(response.status).toBe(303);
    return watcher.config().hunts.at(-1)?.name;
  }

  it("is the film and the cinema when it is left empty", async () => {
    expect(await nameOf({})).toBe("Dune: Parte Tre · UCI Cinemas Verona");
  });

  it("counts the cinemas when they are more than one", async () => {
    expect(await nameOf({ theatre: ["uci-cinemas-verona", "uci-cinemas-milano"] })).toBe("Dune: Parte Tre · 2 cinema");
  });

  it("uses the words of a hunt by title, and the slug of a film nobody lists yet", async () => {
    expect(await nameOf({ movieKind: "title", movieWords: "dune parte" })).toBe("Dune parte · UCI Cinemas Verona");
    expect(await nameOf({ movieSlugs: "film-che-non-esiste" })).toBe("Film che non esiste · UCI Cinemas Verona");
  });

  it("stays within 80 characters, cutting the film and not the cinema", async () => {
    const name = await nameOf({ movieKind: "title", movieWords: "parola ".repeat(20) });

    expect(name?.length).toBeLessThanOrEqual(80);
    expect(name).toMatch(/^Parola parola .*… · UCI Cinemas Verona$/);
  });

  it("is written once: changing the cinema later does not change it", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness);

    await instance.request(`/hunts/${huntId}`, post(huntForm({ name: "" })));
    const first = watcher.config().hunts[0]?.name ?? "";
    await instance.request(`/hunts/${huntId}`, post(huntForm({ name: first, theatre: ["uci-cinemas-milano"] })));

    expect(first).toBe("Dune: Parte Tre · UCI Cinemas Verona");
    expect(watcher.config().hunts[0]?.name).toBe(first);
  });

  it("does not add an error of its own when the cinema is missing", async () => {
    const { instance } = await createWebApp(harness);

    const html = await (await instance.request("/hunts", post(huntForm({ name: "", theatre: [] })))).text();

    expect(html).toContain("almeno un cinema");
    expect(html).not.toContain("da 1 a 80 caratteri");
    expect(html).toMatch(/name="name"[^>]*value=""/);
  });
});

describe("saving while something else changes", () => {
  it("keeps a pause that arrives while the name is being written", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness);
    const theatres = watcher.services.theatres.bind(watcher.services);
    let paused = false;
    watcher.services.theatres = async () => {
      if (!paused) {
        paused = true;
        await watcher.pause(huntId);
      }
      return theatres();
    };

    const response = await instance.request(`/hunts/${huntId}`, post(huntForm({ name: "" })));

    expect(response.headers.get("location")).toBe(`/hunts/${huntId}?saved=1`);
    expect(paused).toBe(true);
    expect(watcher.config().hunts[0]?.enabled).toBe(false);
  });

  it.each([
    ["saving a zone", (id: string) => [`/hunts/${id}/zone`, { performance: PERFORMANCE, rows: "F", seatFrom: "5", seatTo: "16" }] as const, ["5116-2", "5116-9"]],
    ["deleting a zone", (id: string) => [`/hunts/${id}/zones/5116-2/delete`, {}] as const, ["5116-9"]],
  ])("keeps a pause and a zone that arrive while %s", async (_, requestOf, zones) => {
    const { instance, watcher, huntId } = await createWebApp(harness);
    const saveConfig = watcher.saveConfig.bind(watcher);
    watcher.saveConfig = async (next) => {
      await watcher.pause(huntId);
      await saveConfig((config) => ({
        ...config,
        hunts: config.hunts.map((hunt) => ({ ...hunt, hallZones: { ...hunt.hallZones, "5116-9": { kind: "absolute" as const, rows: ["G"], seatFrom: null, seatTo: null } } })),
      }));
      return saveConfig(next);
    };
    const [path, form] = requestOf(huntId);

    const response = await instance.request(path, post(form));

    expect(response.status).toBe(303);
    expect(watcher.config().hunts[0]?.enabled).toBe(false);
    expect(Object.keys(watcher.config().hunts[0]?.hallZones ?? {}).sort()).toEqual(zones);
  });

  it("does not repeat «Caccia salvata.» after another command", async () => {
    const { instance, huntId } = await createWebApp(harness);

    const response = await instance.request(`/hunts/${huntId}/pause`, post({}, { origin: "http://localhost", referer: `http://localhost/hunts/${huntId}?saved=1&from=%2F` }));

    expect(response.headers.get("location")).toBe(`/hunts/${huntId}?from=%2F`);
  });
});

describe("a paused hunt with its dates over", () => {
  const over = changeHunt({ enabled: false, window: { kind: "fixed", from: "2026-11-01", to: "2026-11-15" } });

  it("asks for new dates instead of resuming towards the archive", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness, { mutate: over });

    const response = await instance.request(`/hunts/${huntId}/resume`, post());
    const page = await (await instance.request(response.headers.get("location") ?? "")).text();

    expect(response.headers.get("location")).toBe(`/hunts/${huntId}/edit?restore=dates`);
    expect(watcher.config().hunts[0]?.enabled).toBe(false);
    expect(page).toContain("Le date della caccia sono finite");
  });

  it("resumes once the new dates are saved", async () => {
    const { instance, watcher, huntId } = await createWebApp(harness, { mutate: over });

    await instance.request(`/hunts/${huntId}`, post(huntForm({ restore: "1" })));

    expect(watcher.config().hunts[0]?.enabled).toBe(true);
    expect(watcher.config().hunts[0]?.archivedAt).toBeNull();
  });
});
