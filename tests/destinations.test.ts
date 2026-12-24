import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addressId } from "../src/apprise-address.js";
import { cleanName, createDestinationStore, destinationNames, MAX_DESTINATION_NAME, NO_NAMING, renamedDestinations } from "../src/destinations.js";
import { createStore } from "../src/store.js";

const [FIRST, SECOND, HOME] = ["tgram://111:aaa/1", "tgram://111:aaa/2", "ntfy://home"] as const;
const idOf = addressId;
const shownNames = (addresses: string[], saved = {}) => [...destinationNames(addresses, saved).values()];

describe("names of the destinations", () => {
  it("are the service until one is chosen, with a number from the second on", () => {
    expect(shownNames([FIRST, SECOND, HOME, FIRST])).toEqual(["Telegram", "Telegram 2", "ntfy"]);
  });

  it("never repeat a name that was chosen", () => {
    expect(shownNames([FIRST, SECOND], { [idOf(SECOND)]: "Telegram" })).toEqual(["Telegram 2", "Telegram"]);
  });

  it("follow the address and disappear with it", () => {
    const saved = renamedDestinations([FIRST, HOME], {}, { ...NO_NAMING, chosen: { [idOf(FIRST)]: "Family" } });

    expect(saved).toEqual({ [idOf(FIRST)]: "Family" });
    expect(renamedDestinations([HOME], saved, NO_NAMING)).toEqual({});
  });

  it("number the addresses added together under one name", () => {
    const saved = renamedDestinations([FIRST, SECOND, HOME], {}, { chosen: {}, added: { name: "Family", addresses: [FIRST, SECOND, HOME] } });

    expect(shownNames([FIRST, SECOND, HOME], saved)).toEqual(["Family", "Family 2", "Family 3"]);
  });

  it("stay the default ones when the form sends them back unchanged", () => {
    const chosen = { [idOf(FIRST)]: "Telegram", [idOf(SECOND)]: "Telegram 2" };

    expect(renamedDestinations([FIRST, SECOND], {}, { ...NO_NAMING, chosen })).toEqual({});
  });

  it("can be swapped", () => {
    const saved = { [idOf(FIRST)]: "Family", [idOf(SECOND)]: "Friends" };
    const chosen = { [idOf(FIRST)]: "Friends", [idOf(SECOND)]: "Family" };

    expect(shownNames([FIRST, SECOND], renamedDestinations([FIRST, SECOND], saved, { ...NO_NAMING, chosen }))).toEqual(["Friends", "Family"]);
  });

  it("stay as they were seen when the one before them changes or goes away", () => {
    const renamed = renamedDestinations([FIRST, SECOND], {}, { ...NO_NAMING, chosen: { [idOf(FIRST)]: "Family", [idOf(SECOND)]: "Telegram 2" } });
    const left = renamedDestinations([SECOND], {}, { ...NO_NAMING, chosen: { [idOf(SECOND)]: "Telegram 2" } });

    expect(shownNames([FIRST, SECOND], renamed)).toEqual(["Family", "Telegram 2"]);
    expect(shownNames([SECOND], left)).toEqual(["Telegram 2"]);
  });

  it("stay as they were seen when the one before them is deleted elsewhere", () => {
    const seen = destinationNames([FIRST, SECOND], {});
    const saved = renamedDestinations([SECOND, HOME], {}, NO_NAMING, seen);

    expect(shownNames([SECOND, HOME], saved)).toEqual(["Telegram 2", "ntfy"]);
  });

  it("ignore an empty name and an address that is not there", () => {
    expect(renamedDestinations([FIRST], {}, { ...NO_NAMING, chosen: { [idOf(FIRST)]: "  ", [idOf(HOME)]: "Home" } })).toEqual({});
  });

  it("lose line breaks, control characters and what is over the limit", () => {
    expect(cleanName("  The\n family\u0007 chat ")).toBe("The family chat");
    expect(cleanName("a".repeat(100))).toHaveLength(MAX_DESTINATION_NAME);
  });
});

describe("destinations.json", () => {
  let dataDir: string;
  const file = () => join(dataDir, "destinations.json");

  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "cinema-watch-destinations-"));
  });

  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it("keeps the names without the addresses, readable only by the app", async () => {
    const names = { [idOf(FIRST)]: "Family" };
    await (await createDestinationStore(createStore(dataDir), () => 1)).save(names);

    expect((await createDestinationStore(createStore(dataDir), () => 2)).names()).toEqual(names);
    expect(await readFile(file(), "utf8")).not.toContain("111:aaa");
    if (process.platform !== "win32") expect((await stat(file())).mode & 0o777).toBe(0o600);
  });

  it("is not written when nothing changes", async () => {
    await (await createDestinationStore(createStore(dataDir), () => 1)).save({});

    expect(await readdir(dataDir)).toEqual([]);
  });

  it.each(["{broken", "[]", '{"names":{"a":1}}'])("starts over from the services when it cannot be read, and keeps a copy: %s", async (content) => {
    await writeFile(file(), content);

    const names = await createDestinationStore(createStore(dataDir), () => 42);

    expect(names.names()).toEqual({});
    expect(await readFile(`${file()}.bak-42`, "utf8")).toBe(content);
  });
});
