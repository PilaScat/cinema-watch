import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addressId } from "../src/apprise-address.js";
import { addressDestination, cleanName, createDestinationStore, destinationNames, deviceNamesIn, MAX_DESTINATION_NAME, NO_EDITS, renamedDestinations, type DestinationEdits, type SavedNames } from "../src/destinations.js";
import { createStore } from "../src/store.js";
import { createPushKey } from "../src/web-push.js";
import { FakePush } from "./support/fake-push.js";

const [FIRST, SECOND, HOME] = ["tgram://111:aaa/1", "tgram://111:aaa/2", "ntfy://home"] as const;
const idOf = addressId;
const namesOf = (addresses: string[], saved: SavedNames = {}) => destinationNames(addresses.map(addressDestination), saved);
const shownNames = (addresses: string[], saved?: SavedNames) => [...namesOf(addresses, saved).values()];
const renamed = (addresses: string[], saved: SavedNames, edits: Partial<DestinationEdits> = {}, seen?: Map<string, string>) => renamedDestinations(addresses.map(addressDestination), saved, { ...NO_EDITS, ...edits }, seen);

describe("names of the destinations", () => {
  it("are the service until one is chosen, with a number from the second on", () => {
    expect(shownNames([FIRST, SECOND, HOME, FIRST])).toEqual(["Telegram", "Telegram 2", "ntfy"]);
  });

  it("never repeat a name that was chosen", () => {
    expect(shownNames([FIRST, SECOND], { [idOf(SECOND)]: "Telegram" })).toEqual(["Telegram 2", "Telegram"]);
  });

  it("follow the address and disappear with it", () => {
    const saved = renamed([FIRST, HOME], {}, { names: { [idOf(FIRST)]: "Family" } });

    expect(saved).toEqual({ [idOf(FIRST)]: "Family" });
    expect(renamed([HOME], saved)).toEqual({});
  });

  it("number the addresses added together under one name", () => {
    const saved = renamed([FIRST, SECOND, HOME], {}, { added: { name: "Family", addresses: [FIRST, SECOND, HOME] } });

    expect(shownNames([FIRST, SECOND, HOME], saved)).toEqual(["Family", "Family 2", "Family 3"]);
  });

  it("stay the default ones when the form sends them back unchanged", () => {
    const names = { [idOf(FIRST)]: "Telegram", [idOf(SECOND)]: "Telegram 2" };

    expect(renamed([FIRST, SECOND], {}, { names })).toEqual({});
  });

  it("can be swapped", () => {
    const saved = { [idOf(FIRST)]: "Family", [idOf(SECOND)]: "Friends" };
    const names = { [idOf(FIRST)]: "Friends", [idOf(SECOND)]: "Family" };

    expect(shownNames([FIRST, SECOND], renamed([FIRST, SECOND], saved, { names }))).toEqual(["Friends", "Family"]);
  });

  it("stay as they were seen when the one before them changes or goes away", () => {
    const changed = renamed([FIRST, SECOND], {}, { names: { [idOf(FIRST)]: "Family", [idOf(SECOND)]: "Telegram 2" } });
    const left = renamed([SECOND], {}, { names: { [idOf(SECOND)]: "Telegram 2" } });

    expect(shownNames([FIRST, SECOND], changed)).toEqual(["Family", "Telegram 2"]);
    expect(shownNames([SECOND], left)).toEqual(["Telegram 2"]);
  });

  it("stay as they were seen when the one before them is deleted elsewhere", () => {
    const seen = namesOf([FIRST, SECOND]);
    const saved = renamed([SECOND, HOME], {}, {}, seen);

    expect(shownNames([SECOND, HOME], saved)).toEqual(["Telegram 2", "ntfy"]);
  });

  it("ignore an empty name and an address that is not there", () => {
    expect(renamed([FIRST], {}, { names: { [idOf(FIRST)]: "  ", [idOf(HOME)]: "Home" } })).toEqual({});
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
    await (await createDestinationStore(createStore(dataDir), () => 1)).save({ names });

    expect((await createDestinationStore(createStore(dataDir), () => 2)).data()).toEqual({ names, devices: [], pushKey: null });
    expect(await readFile(file(), "utf8")).not.toContain("111:aaa");
    if (process.platform !== "win32") expect((await stat(file())).mode & 0o777).toBe(0o600);
  });

  it("is not written when nothing changes", async () => {
    await (await createDestinationStore(createStore(dataDir), () => 1)).save({});

    expect(await readdir(dataDir)).toEqual([]);
  });

  it.each(["{broken", "[]", '{"names":{"a":1}}'])("starts over from the services when it cannot be read, and keeps a copy: %s", async (content) => {
    await writeFile(file(), content);

    const destinations = await createDestinationStore(createStore(dataDir), () => 42);

    expect(destinations.data()).toEqual({ names: {}, devices: [], pushKey: null });
    expect(destinations.unreadableCopy).toContain("destinations.json.bak-42");
    expect(await readFile(`${file()}.bak-42`, "utf8")).toBe(content);
  });

  it("keeps what two savings at the same time write", async () => {
    const destinations = await createDestinationStore(createStore(dataDir), () => 1);
    const pushKey = createPushKey();
    await Promise.all([destinations.save({ pushKey }), destinations.save({ names: { a: "Family" } })]);

    expect((await createDestinationStore(createStore(dataDir), () => 2)).data()).toMatchObject({ names: { a: "Family" }, pushKey });
  });

  it("tells the names of the devices to who recovers the password, and nothing when it cannot be read", async () => {
    const phone = new FakePush();
    const devices = [{ id: "a", subscription: phone.subscription("first") }, { id: "b", subscription: phone.subscription("second") }];
    await writeFile(file(), JSON.stringify({ names: { a: "Phone" }, devices, pushKey: null }));
    const names = await deviceNamesIn(createStore(dataDir));
    await writeFile(file(), "{broken");

    expect(names).toEqual(["Phone", "Google"]);
    expect(await deviceNamesIn(createStore(dataDir))).toEqual([]);
  });
});
