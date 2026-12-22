import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp, post } from "./support/web.js";

const CINEMA = "/theatres/uci-cinemas-verona";
const AVENGERS = `${CINEMA}/movies/avengers-doomsday`;

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

async function page(path: string): Promise<string> {
  const { instance } = await createWebApp(harness);
  const response = await instance.request(path);
  expect(response.status).toBe(200);
  return (await response.text()).replaceAll("&amp;", "&");
}

function linksOf(html: string, label: string): Array<[text: string, href: string, selected: boolean]> {
  const nav = new RegExp(`<nav aria-label="${label}"[^>]*>([\\s\\S]*?)</nav>`).exec(html)?.[1] ?? "";
  return [...nav.matchAll(/<a href="([^"]*)"([^>]*)>([^<]*)<\/a>/g)].map((link) => [link[3] ?? "", link[1] ?? "", (link[2] ?? "").includes("aria-current")]);
}

const backOf = (html: string): string | undefined => /<a href="([^"]*)"[^>]*>(?:(?!<\/a>)[\s\S])*Indietro/.exec(html)?.[1];
const rows = (html: string): number => [...html.matchAll(/data-preview-row/g)].length;

describe("format and language filters in a cinema", () => {
  it("offers only the formats and languages on the programme", async () => {
    const html = await page(CINEMA);

    expect(linksOf(html, "Formati")).toEqual([
      ["Tutti i formati", "?", true],
      ["2D", "?format=2D", false],
      ["IMAX", "?format=IMAX", false],
      ["INFINITY VISION", "?format=INFINITY+VISION", false],
      ["XL", "?format=XL", false],
    ]);
    expect(linksOf(html, "Lingue")).toEqual([
      ["Tutte le lingue", "?", true],
      ["ENG", "?lang=ENG", false],
      ["ITA", "?lang=ITA", false],
    ]);
  });

  it("keeps the films with a showing in the chosen format, and carries the filter to the film", async () => {
    const html = await page(`${CINEMA}?format=IMAX`);

    expect(html).toContain(`href="${CINEMA}/movies/dune-parte-tre?format=IMAX"`);
    expect(html).not.toContain(`${CINEMA}/movies/avengers-doomsday`);
    expect(linksOf(html, "Formati").filter(([, , selected]) => selected)).toEqual([["IMAX", "?format=IMAX", true]]);
    expect(linksOf(html, "Lingue")[1]).toEqual(["ENG", "?format=IMAX&lang=ENG", false]);
  });

  it("wants format and language in the same showing", async () => {
    const both = await page(`${CINEMA}?format=2D&lang=ENG`);
    const none = await page(`${CINEMA}?format=XL&lang=ENG`);

    expect(both).toContain(`href="${CINEMA}/movies/avengers-doomsday?format=2D&lang=ENG"`);
    expect(both).not.toContain(`${CINEMA}/movies/dune-parte-tre`);
    expect(none).toContain("Nessun film in programmazione.");
    expect(linksOf(none, "Formati")[0]).toEqual(["Tutti i formati", "?lang=ENG", false]);
  });

  it("ignores a value that is not on the programme", async () => {
    const html = await page(`${CINEMA}?format=4DX&lang=%3Cb%3E`);

    expect(html).toContain(`href="${CINEMA}/movies/dune-parte-tre"`);
    expect(html).toContain(`href="${CINEMA}/movies/avengers-doomsday"`);
    expect(linksOf(html, "Formati")[0]).toEqual(["Tutti i formati", "?", true]);
  });

  it("keeps the filter after a refresh by hand", async () => {
    const { instance } = await createWebApp(harness);
    const html = (await (await instance.request(`${CINEMA}?format=IMAX&lang=ITA`)).text()).replaceAll("&amp;", "&");

    expect(html).toContain(`action="${CINEMA}/refresh?format=IMAX&lang=ITA"`);
    const refreshed = await instance.request(`${CINEMA}/refresh?format=IMAX&lang=ITA`, post());
    expect(refreshed.headers.get("location")).toBe(`${CINEMA}?format=IMAX&lang=ITA`);
    const plain = await instance.request(`${CINEMA}/refresh?format=nope`, post());
    expect(plain.headers.get("location")).toBe(CINEMA);
  });
});

describe("format and language filters in the showings of a film", () => {
  it("keeps the filter across the days, in Show all and in Back", async () => {
    const html = await page(`${AVENGERS}?day=2026-12-16&format=2D`);

    expect(rows(html)).toBe(12);
    expect(linksOf(html, "Giorni").map(([, href]) => href)).toEqual(["?day=2026-12-15&format=2D", "?day=2026-12-16&format=2D"]);
    expect(html).toMatch(/href="\?day=2026-12-16&format=2D&all=1"[^>]*>Mostra tutti \(14\)/);
    expect(backOf(html)).toBe(`${CINEMA}?format=2D`);
  });

  it("shows the showings in the chosen language alone, and the edition as a format", async () => {
    expect(rows(await page(`${AVENGERS}?day=2026-12-16&lang=ENG`))).toBe(2);
    expect(rows(await page(`${AVENGERS}?day=2026-12-16&format=INFINITY+VISION`))).toBe(4);
  });

  it("keeps the day and the page of origin when the filter changes", async () => {
    const html = await page(`${AVENGERS}?day=2026-12-16&from=%2Fsearch&lang=ENG`);

    expect(linksOf(html, "Formati")[1]).toEqual(["2D", "?day=2026-12-16&from=%2Fsearch&format=2D&lang=ENG", false]);
    expect(backOf(html)).toBe("/search");
  });

  it("leaves the filters in sight when nothing matches", async () => {
    const html = await page(`${AVENGERS}?format=XL&lang=ENG`);

    expect(html).toContain("Nessuno spettacolo.");
    expect(linksOf(html, "Lingue")[0]).toEqual(["Tutte le lingue", "?format=XL", false]);
  });

  it("has no filters for a film with one format and one language", async () => {
    const html = await page(`${CINEMA}/movies/dune-parte-tre`);

    expect(html).not.toContain('aria-label="Formati"');
    expect(html).not.toContain('aria-label="Lingue"');
  });
});
