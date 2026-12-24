import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Config } from "../src/model.js";
import { createHarness, MINUTE, type Harness } from "./support/harness.js";
import { createWebApp, post } from "./support/web.js";

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

async function app(mutate?: (config: Config) => void) {
  const { instance, watcher, huntId } = await createWebApp(harness, mutate === undefined ? {} : { mutate });
  await watcher.tick();
  const page = async (path: string) => (await instance.request(path)).text();
  const delayOf = async (path: string) => {
    const [, delay] = /<body[^>]* data-reload-after="(\d+)"/.exec(await page(path)) ?? [];
    return delay === undefined ? null : Number(delay);
  };
  return { instance, page, delayOf, huntId };
}

describe("the home and the page of a hunt", () => {
  it("reload after the next round, with time for it to end", async () => {
    const { delayOf, huntId } = await app();

    expect(await delayOf("/")).toBe(5 * MINUTE + 45_000);
    harness.advance(2 * MINUTE);
    expect(await delayOf(`/hunts/${huntId}`)).toBe(3 * MINUTE + 45_000);
  });

  it("wait a minute at least, also when the round is late", async () => {
    const { delayOf } = await app();
    harness.advance(5 * MINUTE - 5_000);
    const close = await delayOf("/");
    harness.advance(20 * MINUTE);

    expect([close, await delayOf("/")]).toEqual([MINUTE, MINUTE]);
  });

  it("wait for the end of the quiet hours", async () => {
    const { delayOf } = await app((config) => {
      config.settings.quietHours = { from: "11:00", to: "12:59" };
    });

    expect(await delayOf("/")).toBe(2 * 60 * MINUTE + 45_000);
  });

  it("do not reload without active hunts", async () => {
    const { instance, delayOf, huntId } = await app();
    await instance.request(`/hunts/${huntId}/pause`, post());

    expect([await delayOf("/"), await delayOf(`/hunts/${huntId}`)]).toEqual([null, null]);
  });

  it("come back without the message of what was just done", async () => {
    const { page, huntId } = await app();

    expect(await page(`/hunts/${huntId}?saved=1&from=%2Ftheatres`)).toContain(`data-reload-path="/hunts/${huntId}?from=%2Ftheatres"`);
    expect(await page(`/hunts/${huntId}?sent=ok`)).toContain(`data-reload-path="/hunts/${huntId}"`);
  });
});

describe("the other pages", () => {
  it("stay as they are", async () => {
    const { delayOf, huntId } = await app();
    const paths = [`/hunts/${huntId}/edit`, "/hunts/new", "/settings", "/log", "/tickets", "/theatres"];

    expect(await Promise.all(paths.map(delayOf))).toEqual(paths.map(() => null));
  });
});
