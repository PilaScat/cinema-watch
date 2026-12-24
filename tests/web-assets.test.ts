import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./support/harness.js";
import { createWebApp } from "./support/web.js";

const sources = fileURLToPath(new URL("../src/web/public/", import.meta.url));
const FOREVER = "public, max-age=31536000, immutable";

let harness: Harness;
let publicDir: string;

beforeEach(async () => {
  harness = await createHarness();
  publicDir = await mkdtemp(join(tmpdir(), "cinema-watch-public-"));
  await cp(sources, publicDir, { recursive: true });
  await writeFile(join(publicDir, "app.css"), "body{}");
});

afterEach(async () => {
  await harness.dispose();
  await rm(publicDir, { recursive: true, force: true });
});

function assetsIn(html: string): string[] {
  return [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css)[^"]*)"/g)].map(([, address]) => address ?? "");
}

describe("styles and scripts", () => {
  it("carry the fingerprint of their content in every page", async () => {
    const { instance, huntId } = await createWebApp(harness, { publicDir });
    const pages = ["/", "/hunts", `/hunts/${huntId}`, `/hunts/${huntId}/edit`, `/hunts/${huntId}/zone`, "/movies", "/theatres", "/tickets", "/log", "/settings"];

    const found = (await Promise.all(pages.map(async (page) => assetsIn(await (await instance.request(page)).text())))).flat();

    expect(found.length).toBeGreaterThanOrEqual(pages.length * 2);
    expect(found.filter((address) => !/\?v=[0-9a-f]{12}$/.test(address))).toEqual([]);
  });

  it("stay in the browser for a year with the right fingerprint, and are asked again with an old one or without", async () => {
    const { instance } = await createWebApp(harness, { publicDir });
    const address = assetsIn(await (await instance.request("/")).text()).find((found) => found.includes("app.js")) ?? "";

    const answers = await Promise.all([address, "/assets/app.js?v=000000000000", "/assets/app.js"].map(async (path) => instance.request(path)));

    expect(answers.map((answer) => answer.headers.get("cache-control"))).toEqual([FOREVER, "no-cache", "no-cache"]);
  });

  it("are not sent again when they have not changed", async () => {
    const { instance } = await createWebApp(harness, { publicDir });

    const first = await instance.request("/assets/app.js");
    const again = await instance.request("/assets/app.js", { headers: { "if-none-match": first.headers.get("etag") ?? "" } });

    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
  });

  it("leaves fonts, logo and icons at one hour", async () => {
    const { instance } = await createWebApp(harness, { publicDir });

    const answers = await Promise.all(["/assets/logo.svg", "/assets/icons/icon-192.png"].map(async (path) => instance.request(path)));

    expect(answers.map((answer) => answer.headers.get("cache-control"))).toEqual(["public, max-age=3600", "public, max-age=3600"]);
    expect(answers.every((answer) => answer.headers.get("etag") !== null)).toBe(true);
  });

  it("keep their exact content", async () => {
    const { instance } = await createWebApp(harness, { publicDir });

    expect(await (await instance.request("/assets/app.js")).text()).toBe(await readFile(join(sources, "app.js"), "utf8"));
  });
});
