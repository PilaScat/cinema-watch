import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAccess, resetAccess, type FixedPassword, type Passkey } from "../src/access/access.js";
import { MAX_PASSWORD } from "../src/access/passwords.js";
import { createStore } from "../src/store.js";

const PASSKEY: Passkey = { id: "one", publicKey: "key", counter: 0, transports: ["internal"], origin: "https://cinema.example.com", name: "Phone", createdAt: 1, usedAt: null };
const FIXED: FixedPassword = { sessionKey: Buffer.from("fixed"), matches: (given) => Promise.resolve(given === "fixed password") };
const noWait = () => Promise.resolve();

let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "cinema-watch-access-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

const store = () => createStore(dataDir);
const saved = () => readFile(join(dataDir, "access.json"), "utf8");
const leave = (content: string) => writeFile(join(dataDir, "access.json"), content);

describe("creating the password", () => {
  it("opens the app with that password and never stores it as it is", async () => {
    const access = createAccess(store(), null);

    await access.create("a long enough password");

    expect((await access.state()).mode).toBe("password");
    expect(await access.unlock("a long enough password")).not.toBeNull();
    expect(await access.unlock("a long enough passwore")).toBeNull();
    expect(await saved()).not.toContain("a long enough password");
  });

  it("keeps the first one when two arrive together", async () => {
    const access = createAccess(store(), null);

    const results = await Promise.allSettled([access.create("the first password"), access.create("the second password")]);

    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    const winners = await Promise.all([access.unlock("the first password"), access.unlock("the second password")]);
    expect(winners.filter((key) => key !== null)).toHaveLength(1);
  });

  it("refuses one that is too short or too long", async () => {
    const access = createAccess(store(), null);

    await expect(access.create("nine char")).rejects.toMatchObject({ code: "length" });
    await expect(access.create("a".repeat(MAX_PASSWORD + 1))).rejects.toMatchObject({ code: "length" });
    expect((await access.state()).mode).toBe("setup");
  });

  it("refuses to create or change one when it comes from the environment", async () => {
    const access = createAccess(store(), FIXED);

    await expect(access.create("a long enough password")).rejects.toMatchObject({ code: "fixed" });
    await expect(access.change("a long enough password")).rejects.toMatchObject({ code: "fixed" });
  });
});

describe("a damaged access file", () => {
  it.each([
    ["cut in half", '{"password":"abc'],
    ["empty", ""],
    ["null", "null"],
    ["an empty object", "{}"],
    ["a password that is not a hash", '{"password":"segreta","generation":"g","passkeys":[]}'],
    ["passkeys only", JSON.stringify({ password: null, generation: "g", passkeys: [PASSKEY] })],
  ])("never goes back to the creation of the password: %s", async (_name, content) => {
    await leave(content);
    const access = createAccess(store(), null);

    expect((await access.state()).mode).toBe("recovery");
    expect(await access.unlock("segreta")).toBeNull();
    expect(await access.unlock("")).toBeNull();
    await expect(access.create("a long enough password")).rejects.toThrow("Access refused");
    expect(await saved()).toBe(content);
  });

  it("still reads the passkeys next to a password it cannot use", async () => {
    await leave(JSON.stringify({ password: 7, generation: "g", passkeys: [PASSKEY] }));

    expect((await createAccess(store(), null).state()).passkeys).toEqual([PASSKEY]);
  });
});

describe("sessions", () => {
  it("end with a new password and with a deleted passkey, not with a new passkey or its use", async () => {
    const access = createAccess(store(), null);
    const first = await access.create("a long enough password");

    const added = await access.addPasskey(PASSKEY);
    const used = await access.recordUse(PASSKEY.id, 1, 2);
    const removed = await access.removePasskey(PASSKEY.id);
    const changed = await access.change("another long password");

    expect([added.equals(first), used.equals(first)]).toEqual([true, true]);
    expect(new Set([first, removed, changed].map((key) => key.toString())).size).toBe(3);
    expect((await access.state()).sessionKey.equals(changed)).toBe(true);
  });

  it("stay open when the first passkey is added next to the password of the environment", async () => {
    const access = createAccess(store(), FIXED);
    const before = (await access.state()).sessionKey;

    await access.addPasskey(PASSKEY);

    expect((await access.state()).sessionKey.equals(before)).toBe(true);
    expect((await access.state()).mode).toBe("variable");
  });

  it("opened while the password changes are tied to the old one", async () => {
    const access = createAccess(store(), null);
    await access.create("a long enough password");

    const [opened] = await Promise.all([access.unlock("a long enough password"), access.change("another long password")]);

    expect(opened?.equals((await access.state()).sessionKey)).not.toBe(true);
  });
});

describe("passkeys", () => {
  it("does not bring back one deleted while it was being used", async () => {
    const access = createAccess(store(), null);
    await access.create("a long enough password");
    await access.addPasskey(PASSKEY);

    const results = await Promise.allSettled([access.removePasskey("one"), access.recordUse("one", 5, 10)]);

    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
    expect((await access.state()).passkeys).toEqual([]);
  });

  it("does not lose any when many arrive together", async () => {
    const access = createAccess(store(), null);
    await access.create("a long enough password");

    await Promise.all(Array.from({ length: 20 }, (_value, index) => access.addPasskey({ ...PASSKEY, id: `key-${index}` })));

    expect((await access.state()).passkeys).toHaveLength(20);
  });
});

describe("a lost password", () => {
  it("starts over with a new one and no passkeys, even from a damaged file", async () => {
    await leave('{"password":"abc');

    const { password, removedPasskeys } = await resetAccess(store(), { hasFixedPassword: false, settle: noWait });

    const access = createAccess(store(), null);
    expect(removedPasskeys).toBe(0);
    expect(await access.unlock(password ?? "")).not.toBeNull();
    expect(await access.state()).toMatchObject({ mode: "password", passkeys: [] });
  });

  it("gives no password when it comes from the environment, but closes the sessions and drops the passkeys", async () => {
    const access = createAccess(store(), FIXED);
    await access.addPasskey(PASSKEY);
    const before = (await access.state()).sessionKey;

    const result = await resetAccess(store(), { hasFixedPassword: true, settle: noWait });

    expect(result).toEqual({ password: null, removedPasskeys: 1 });
    expect((await access.state()).passkeys).toEqual([]);
    expect((await access.state()).sessionKey.equals(before)).toBe(false);
  });

  it("repairs a damaged file when the password comes from the environment", async () => {
    await leave("null");

    await resetAccess(store(), { hasFixedPassword: true, settle: noWait });
    const access = createAccess(store(), FIXED);
    await access.addPasskey(PASSKEY);

    expect((await access.state()).passkeys).toEqual([PASSKEY]);
  });

  it("closes the sessions even when the password comes from the environment and no file exists", async () => {
    const access = createAccess(store(), FIXED);
    const before = (await access.state()).sessionKey;

    expect(await resetAccess(store(), { hasFixedPassword: true, settle: noWait })).toEqual({ password: null, removedPasskeys: 0 });

    expect((await access.state()).sessionKey.equals(before)).toBe(false);
    expect((await access.state()).mode).toBe("variable");
  });

  it("wins over an app that writes the old file back", async () => {
    const access = createAccess(store(), null);
    await access.create("a long enough password");
    await access.addPasskey(PASSKEY);
    const old = await saved();
    let interferences = 2;

    const { password } = await resetAccess(store(), {
      hasFixedPassword: false,
      settle: async () => {
        if (interferences > 0) await leave(old);
        interferences -= 1;
      },
    });

    expect(await access.unlock("a long enough password")).toBeNull();
    expect(await access.unlock(password ?? "")).not.toBeNull();
    expect((await access.state()).passkeys).toEqual([]);
  });

  it("gives up with an error when the file never stays as written", async () => {
    await expect(resetAccess(store(), { hasFixedPassword: false, settle: () => leave("null") })).rejects.toMatchObject({ code: "broken" });
  });
});
