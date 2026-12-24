import type { PathLike } from "node:fs";
import * as nodeFs from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetAccess } from "../src/access/access.js";
import type { Config } from "../src/model.js";
import { createStore } from "../src/store.js";
import { createApp } from "../src/web/app.js";
import { createLockout } from "../src/web/auth.js";
import { FakeAuthenticator } from "./support/authenticator.js";
import { createHarness, type Harness } from "./support/harness.js";
import { addPasskey, createVisitor, enterWithPasskey } from "./support/visitor.js";
import { askingFor, PASSWORD, savePassword } from "./support/web.js";

const publicDir = fileURLToPath(new URL("../src/web/public/", import.meta.url));
const assetsDir = fileURLToPath(new URL("../assets/", import.meta.url));
const DAY = 24 * 60 * 60_000;
const SITE = "https://cinema.example.com";
const NEW_PASSWORD = "another long password";
const OPEN_ROUTES = [
  "GET /api/status",
  "GET /assets/:folder{(fonts|icons)}/:name",
  "GET /assets/:name",
  "GET /health",
  "GET /login",
  "GET /manifest.webmanifest",
  "GET /setup",
  "GET /sw.js",
  "POST /login",
  "POST /login/passkey",
  "POST /login/passkey/options",
  "POST /setup",
];

let harness: Harness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await harness.dispose();
});

async function app(options: { env?: NodeJS.ProcessEnv; mutate?: (config: Config) => void; warnings?: string[] } = {}) {
  await harness.seed(options.mutate);
  return appOnSameData(options);
}

async function appOnSameData(options: { env?: NodeJS.ProcessEnv; warnings?: string[] } = {}) {
  const watcher = await harness.watcher();
  return askingFor(await createApp({ watcher, version: "v2026.10.1", dataDir: harness.dataDir, env: options.env ?? {}, now: () => harness.now(), publicDir, assetsDir }), "it");
}

function login(password: string, headers: Record<string, string> = {}) {
  return {
    method: "POST",
    body: new URLSearchParams({ password }),
    headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://localhost", ...headers },
  };
}

async function protectedApp(options: { env?: NodeJS.ProcessEnv; passkeys?: unknown[] } = {}) {
  await harness.seed((config) => {
    config.settings.publicUrl = SITE;
  });
  if (options.env === undefined) await savePassword(harness.dataDir, { passkeys: options.passkeys ?? [] });
  return appOnSameData(options);
}

async function signedInVisitor(instance: Awaited<ReturnType<typeof app>>, origin = SITE, password = PASSWORD) {
  const visitor = createVisitor(instance, origin);
  await visitor.post("/login", { password });
  return visitor;
}

async function renameWhenFree(from: PathLike, to: PathLike): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      return await nodeFs.rename(from, to);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  return nodeFs.rename(from, to);
}

const accessFile = () => join(harness.dataDir, "access.json");

async function sessionCookie(instance: Awaited<ReturnType<typeof app>>, password: string): Promise<string> {
  const response = await instance.request("/login", login(password));
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

describe("addresses the app answers to before there is a password", () => {
  it("refuses a public name it was not told about, so another site cannot pose as the app", async () => {
    const instance = await app();

    const response = await instance.request("http://evil.example/setup");

    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("<form");
  });

  it("asks to create the password on an IP, on localhost, on a local network name and on the public address from the settings", async () => {
    const instance = await app({
      mutate: (config) => {
        config.settings.publicUrl = "https://cinema.example.com";
      },
    });

    const targets = await Promise.all(
      ["http://192.168.1.20:8790/", "http://localhost:8790/", "http://tower/", "http://tower.local:8790/", "https://cinema.example.com/", "http://[fd00::1]:8790/"].map(
        async (url) => (await instance.request(url)).headers.get("location"),
      ),
    );

    expect(targets).toEqual(["/setup", "/setup", "/setup", "/setup", "/setup", "/setup"]);
  });

  it("keeps the health check open on any name", async () => {
    const instance = await app();

    expect((await instance.request("http://evil.example/health")).status).toBe(200);
  });

  it("leaves the name alone when a password protects the app", async () => {
    const instance = await app({ env: { UI_PASSWORD: "segreta" } });

    const response = await instance.request("http://cinema.example.org/");

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
  });
});

describe("session", () => {
  it("ends after 30 days even if the browser still sends the cookie", async () => {
    const instance = await app({ env: { UI_PASSWORD: "segreta" } });
    const cookie = await sessionCookie(instance, "segreta");

    const before = await instance.request("/", { headers: { cookie } });
    harness.advance(31 * DAY);
    const after = await instance.request("/", { headers: { cookie } });

    expect(before.status).toBe(200);
    expect(after.status).toBe(303);
  });

  it("ends when the password changes", async () => {
    const first = await app({ env: { UI_PASSWORD: "segreta" } });
    const cookie = await sessionCookie(first, "segreta");
    const second = await appOnSameData({ env: { UI_PASSWORD: "nuova" } });

    expect((await second.request("/", { headers: { cookie } })).status).toBe(303);
  });

  it("offers a way out from every page", async () => {
    const guarded = await app({ env: { UI_PASSWORD: "segreta" } });
    const cookie = await sessionCookie(guarded, "segreta");

    expect(await (await guarded.request("/", { headers: { cookie } })).text()).toContain('action="/logout"');
  });
});

describe("failed logins behind a trusted proxy", () => {
  it("counts them on the address the proxy added, not on the one the client wrote", async () => {
    const instance = await app({ env: { UI_PASSWORD: "segreta", TRUST_PROXY: "1" } });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await instance.request("/login", login("no", { "x-forwarded-for": `10.0.0.${attempt}, 203.0.113.7` }));
    }
    const locked = await instance.request("/login", login("segreta", { "x-forwarded-for": "10.0.0.99, 203.0.113.7" }));
    const other = await instance.request("/login", login("segreta", { "x-forwarded-for": "10.0.0.99, 203.0.113.8" }));

    expect(await locked.text()).toContain("Troppi tentativi");
    expect(other.status).toBe(303);
  });
});

describe("failed login memory", () => {
  it("forgets an address 15 minutes after its last failure and never tracks more than 1000", () => {
    let clock = 0;
    const lockout = createLockout(() => clock);

    for (let index = 0; index < 1500; index += 1) lockout.tryOnce(`198.51.100.${index}`);
    const whileFlooded = lockout.tracked();
    clock += 16 * 60_000;
    lockout.tryOnce("203.0.113.1");

    expect(whileFlooded).toBe(1000);
    expect(lockout.tracked()).toBe(1);
  });
});

describe("status for Homepage", () => {
  it("gives the totals but not the names of the hunts to who has not logged in", async () => {
    const instance = await app({ env: { UI_PASSWORD: "segreta" } });
    const cookie = await sessionCookie(instance, "segreta");

    const anonymous = (await (await instance.request("/api/status")).json()) as { activeHunts: number; hunts: unknown[] };
    const loggedIn = (await (await instance.request("/api/status", { headers: { cookie } })).json()) as { hunts: Array<{ name: string }> };

    expect(anonymous.activeHunts).toBe(1);
    expect(anonymous.hunts).toEqual([]);
    expect(loggedIn.hunts.map((hunt) => hunt.name)).toEqual(["Dune IMAX Verona"]);
  });
});

describe("every page and every action", () => {
  async function openRoutes(instance: Awaited<ReturnType<typeof app>>, entrance: string): Promise<string[]> {
    const routes = [...new Set(instance.routes.filter(({ method }) => method !== "ALL").map(({ method, path }) => `${method} ${path}`))];
    const visitor = createVisitor(instance);
    const answers = await Promise.all(
      routes.map(async (route) => {
        const [method = "", path = ""] = route.split(" ");
        const address = path.replace(/:folder\{[^}]*\}/, "icons").replaceAll(/:[A-Za-z]+(\{[^}]*\})?\??/g, "x");
        const response = method === "GET" ? await visitor.get(address) : await visitor.post(address);
        const target = response.headers.get("location") ?? "";
        return { route, isClosed: response.status === 303 && target.split("?")[0] === entrance };
      }),
    );
    expect(answers.length).toBeGreaterThan(40);
    return answers.filter(({ isClosed }) => !isClosed).map(({ route }) => route);
  }

  it("ask to sign in, except the ones needed to do it", async () => {
    const open = await openRoutes(await protectedApp(), "/login");

    expect(open.sort()).toEqual(OPEN_ROUTES.filter((route) => route !== "POST /setup"));
  });

  it("ask to create the password until there is one", async () => {
    const open = await openRoutes(await app(), "/setup");

    expect(open.every((route) => OPEN_ROUTES.includes(route))).toBe(true);
  });

  it("are refused when the request comes from another site", async () => {
    const instance = await protectedApp();
    const visitor = await signedInVisitor(instance, "http://localhost");
    const cookie = [...visitor.cookies].map(([name, value]) => `${name}=${value}`).join("; ");

    const response = await instance.request("/settings/password", { ...login("x", { origin: "https://evil.example", cookie }) });

    expect(response.status).toBe(403);
  });
});

describe("creating the password", () => {
  it("lets in who creates it and brings back to the page that was asked", async () => {
    const instance = await app();
    const visitor = createVisitor(instance);

    const first = await visitor.get("/tickets?past=1");
    const form = await visitor.get(first.headers.get("location") ?? "");
    const created = await visitor.post("/setup", { password: NEW_PASSWORD, repeat: NEW_PASSWORD, from: "/tickets?past=1" });
    const page = await visitor.get(created.headers.get("location") ?? "");

    expect(first.headers.get("location")).toBe("/setup?from=%2Ftickets%3Fpast%3D1");
    expect(await form.text()).toContain('name="from" value="/tickets?past=1"');
    expect(created.headers.get("location")).toBe("/tickets?past=1");
    expect(page.status).toBe(200);
  });

  it("says what is wrong and creates nothing", async () => {
    const instance = await app();
    const visitor = createVisitor(instance);

    const short = await visitor.post("/setup", { password: "corta", repeat: "corta" });
    const different = await visitor.post("/setup", { password: NEW_PASSWORD, repeat: PASSWORD });

    expect([short.status, different.status]).toEqual([400, 400]);
    expect(await short.text()).toContain("Almeno 10 caratteri");
    expect(await different.text()).toContain("Le due password sono diverse");
    expect((await visitor.get("/")).headers.get("location")).toBe("/setup");
  });

  it("lets in only one of two who create it together", async () => {
    const instance = await app();
    const visitors = [createVisitor(instance), createVisitor(instance)];

    await Promise.all(visitors.map((visitor, index) => visitor.post("/setup", { password: `password number ${index}`, repeat: `password number ${index}` })));
    const statuses = await Promise.all(visitors.map(async (visitor) => (await visitor.get("/")).status));

    expect(statuses.sort()).toEqual([200, 303]);
  });

  it("is closed once the password exists, and with UI_PASSWORD", async () => {
    const existing = createVisitor(await protectedApp());
    const before = await nodeFs.readFile(accessFile(), "utf8");

    const attempt = await existing.post("/setup", { password: NEW_PASSWORD, repeat: NEW_PASSWORD });

    expect(attempt.headers.get("location")).toBe("/login");
    expect(await nodeFs.readFile(accessFile(), "utf8")).toBe(before);
    expect((await existing.get("/setup")).headers.get("location")).toBe("/");
    const variable = createVisitor(await appOnSameData({ env: { UI_PASSWORD: "segreta" } }));
    expect((await variable.get("/")).headers.get("location")).toBe("/login");
  });

  it.each(['{"password":"abc', "", "null"])("stays closed with a damaged file: %j", async (content) => {
    await app();
    await nodeFs.writeFile(accessFile(), content);
    const visitor = createVisitor(await appOnSameData());

    const home = await visitor.get("/");
    const entrance = await (await visitor.get("/login")).text();
    const setup = await visitor.post("/setup", { password: NEW_PASSWORD, repeat: NEW_PASSWORD });
    const attempt = await visitor.post("/login", { password: NEW_PASSWORD });

    expect(home.headers.get("location")).toBe("/login");
    expect(entrance).toContain("docker exec cinema-watch node dist/reset-password.js");
    expect(setup.headers.get("location")).toBe("/login");
    expect(attempt.status).toBe(400);
    expect(await nodeFs.readFile(accessFile(), "utf8")).toBe(content);
  });
});

describe("back to the page that was asked", () => {
  it.each([
    ["/hunts?sort=name", "/hunts?sort=name"],
    ["https://evil.example/", "/"],
    ["//evil.example/", "/"],
    ["/\\evil.example", "/"],
    ["javascript:alert(1)", "/"],
  ])("goes from %s to %s", async (from, target) => {
    const visitor = createVisitor(await protectedApp());

    const response = await visitor.post("/login", { password: PASSWORD, from });

    expect(response.headers.get("location")).toBe(target);
  });
});

describe("back to a page written to lead outside", () => {
  it.each(["/.//evil.example/login", "/..//evil.example", "/a/..//evil.example", "/%2e//evil.example"])("stays in the app with %s", async (from) => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    const owner = await signedInVisitor(instance);
    await addPasskey(owner, authenticator, SITE);
    const address = `/login?from=${encodeURIComponent(from)}`;

    const signedIn = await owner.get(address);
    const page = await (await createVisitor(instance, SITE).get(address)).text();

    expect(signedIn.headers.get("location")).toBe("/");
    expect(page).toContain('data-passkey-login="/"');
  });
});

describe("changing the password", () => {
  it("asks for the current one, keeps this device in and sends the others out", async () => {
    const instance = await protectedApp();
    const [here, elsewhere] = [await signedInVisitor(instance), await signedInVisitor(instance)];

    const wrong = await here.post("/settings/password", { current: "not the password", password: NEW_PASSWORD, repeat: NEW_PASSWORD });
    const changed = await here.post("/settings/password", { current: PASSWORD, password: NEW_PASSWORD, repeat: NEW_PASSWORD });

    expect(wrong.status).toBe(400);
    expect(await wrong.text()).toContain("Password attuale errata");
    expect(changed.headers.get("location")).toBe("/settings?access=changed#access");
    expect((await here.get("/")).status).toBe(200);
    expect((await elsewhere.get("/")).status).toBe(303);
    expect((await createVisitor(instance).post("/login", { password: PASSWORD })).status).toBe(400);
    expect((await createVisitor(instance).post("/login", { password: NEW_PASSWORD })).status).toBe(303);
  });

  it("refuses a short one and two different ones", async () => {
    const visitor = await signedInVisitor(await protectedApp());

    const short = await visitor.post("/settings/password", { current: PASSWORD, password: "corta", repeat: "corta" });
    const different = await visitor.post("/settings/password", { current: PASSWORD, password: NEW_PASSWORD, repeat: PASSWORD });

    expect([short.status, different.status]).toEqual([400, 400]);
  });

  it("stops after five wrong current passwords", async () => {
    const visitor = await signedInVisitor(await protectedApp());
    const attempt = () => visitor.post("/settings/password", { current: "not the password", password: NEW_PASSWORD, repeat: NEW_PASSWORD });

    for (let index = 0; index < 5; index += 1) await attempt();

    expect(await (await attempt()).text()).toContain("Troppi tentativi");
  });

  it("is not possible with UI_PASSWORD, and the page says so", async () => {
    const instance = await protectedApp({ env: { UI_PASSWORD: "segreta" } });
    const visitor = await signedInVisitor(instance, SITE, "segreta");

    const attempt = await visitor.post("/settings/password", { current: "segreta", password: NEW_PASSWORD, repeat: NEW_PASSWORD });
    const page = await (await visitor.get("/settings")).text();

    expect(attempt.headers.get("location")).toBe("/settings#access");
    expect(page).toContain("UI_PASSWORD");
    expect(page).not.toContain('action="/settings/password"');
    expect((await visitor.get("/")).status).toBe(200);
  });
});

describe("attempts", () => {
  it("counts them before checking, so many at once do not get through", async () => {
    const instance = await protectedApp();

    const answers = await Promise.all(Array.from({ length: 20 }, async () => (await createVisitor(instance).post("/login", { password: "wrong" })).text()));

    expect(answers.filter((html) => html.includes("Password errata"))).toHaveLength(5);
    expect(answers.filter((html) => html.includes("Troppi tentativi"))).toHaveLength(15);
  });
});

describe("passkeys", () => {
  it("lets in with one, in the address where it was added", async () => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    const owner = await signedInVisitor(instance);

    const added = await addPasskey(owner, authenticator, SITE, "Telefono di prova");
    const settings = await (await owner.get("/settings")).text();
    const visitor = createVisitor(instance, SITE);
    const entrance = await (await visitor.get("/login")).text();
    const entered = await enterWithPasskey(visitor, authenticator, SITE);

    expect(added.status).toBe(200);
    expect(settings).toContain("Telefono di prova");
    expect(entrance).toContain("data-passkey-login");
    expect(entered.status).toBe(200);
    expect((await visitor.get("/")).status).toBe(200);
    expect(await (await createVisitor(instance, "http://192.168.1.20:8790").get("/login")).text()).not.toContain("data-passkey-login");
  });

  it("refuses one never added, a used challenge and an answer meant for another address", async () => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    await addPasskey(await signedInVisitor(instance), authenticator, SITE);
    const visitor = createVisitor(instance, SITE);
    const { challenge } = (await (await visitor.json("/login/passkey/options", {})).json()) as { challenge: string };
    const cookies = new Map(visitor.cookies);
    const answer = authenticator.login(challenge, SITE);

    const unknown = await enterWithPasskey(createVisitor(instance, SITE), new FakeAuthenticator(), SITE);
    const elsewhere = await enterWithPasskey(createVisitor(instance, SITE), authenticator, "https://evil.example");
    const first = await visitor.json("/login/passkey", answer);
    cookies.forEach((value, name) => visitor.cookies.set(name, value));
    const again = await visitor.json("/login/passkey", answer);

    expect([unknown.status, elsewhere.status, first.status, again.status]).toEqual([401, 401, 200, 401]);
  });

  it("does not add one without having signed in, nor with an expired challenge", async () => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    const owner = await signedInVisitor(instance);
    const { challenge } = (await (await owner.json("/settings/passkeys/options", {})).json()) as { challenge: string };

    const stranger = await createVisitor(instance, SITE).json("/settings/passkeys/options", {});
    harness.advance(6 * 60_000);
    const late = await owner.json("/settings/passkeys", { name: "Tardi", response: authenticator.register(challenge, SITE) });

    expect(stranger.status).toBe(303);
    expect(late.status).toBe(400);
  });

  it("deleting one sends the other devices out and stops it", async () => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    const owner = await signedInVisitor(instance);
    await addPasskey(owner, authenticator, SITE);
    const phone = createVisitor(instance, SITE);
    await enterWithPasskey(phone, authenticator, SITE);

    const deleted = await owner.post(`/settings/passkeys/${authenticator.id.toString("base64url")}/delete`);
    const missing = await owner.post("/settings/passkeys/unknown/delete");

    expect(deleted.headers.get("location")).toBe("/settings?access=deleted#access");
    expect(missing.headers.get("location")).toBe("/settings#access");
    expect((await owner.get("/")).status).toBe(200);
    expect((await phone.get("/")).status).toBe(303);
    expect((await enterWithPasskey(phone, authenticator, SITE)).status).toBe(401);
  });

  it("are not disturbed by who asks for many challenges without signing in", async () => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    await addPasskey(await signedInVisitor(instance), authenticator, SITE);
    const visitor = createVisitor(instance, SITE);
    const { challenge } = (await (await visitor.json("/login/passkey/options", {})).json()) as { challenge: string };

    for (let index = 0; index < 300; index += 1) await createVisitor(instance, SITE).json("/login/passkey/options", {});

    expect((await visitor.json("/login/passkey", authenticator.login(challenge, SITE))).status).toBe(200);
  });

  it("refuses a challenge written by hand and one asked for another purpose", async () => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    const owner = await signedInVisitor(instance);
    await addPasskey(owner, authenticator, SITE);
    const visitor = createVisitor(instance, SITE);

    visitor.cookies.set("cw_challenge", `${harness.now() + 60_000}.bWFkZS11cA.bWFkZS11cA`);
    const invented = await visitor.json("/login/passkey", authenticator.login("bWFkZS11cA", SITE));
    const { challenge } = (await (await owner.json("/settings/passkeys/options", {})).json()) as { challenge: string };
    const wrongPurpose = await owner.json("/login/passkey", authenticator.login(challenge, SITE));

    expect([invented.status, wrongPurpose.status]).toEqual([401, 401]);
  });

  it("still lets in when the password can no longer be read, and lets create a new one", async () => {
    const instance = await protectedApp();
    const authenticator = new FakeAuthenticator();
    await addPasskey(await signedInVisitor(instance), authenticator, SITE);
    const file = JSON.parse(await nodeFs.readFile(accessFile(), "utf8")) as Record<string, unknown>;
    await nodeFs.writeFile(accessFile(), JSON.stringify({ ...file, password: null }));
    const visitor = createVisitor(instance, SITE);

    const entered = await enterWithPasskey(visitor, authenticator, SITE);
    const changed = await visitor.post("/settings/password", { password: NEW_PASSWORD, repeat: NEW_PASSWORD });

    expect(entered.status).toBe(200);
    expect(changed.headers.get("location")).toBe("/settings?access=changed#access");
    expect((await createVisitor(instance).post("/login", { password: NEW_PASSWORD })).status).toBe(303);
  });

  it("works next to UI_PASSWORD without sending this device out", async () => {
    const instance = await protectedApp({ env: { UI_PASSWORD: "segreta" } });
    const authenticator = new FakeAuthenticator();
    const owner = await signedInVisitor(instance, SITE, "segreta");

    const added = await addPasskey(owner, authenticator, SITE);

    expect(added.status).toBe(200);
    expect((await owner.get("/")).status).toBe(200);
    expect((await enterWithPasskey(createVisitor(instance, SITE), authenticator, SITE)).status).toBe(200);
  });
});

describe("the session cookie", () => {
  it("is secure when the form comes from an https page, and not on the same name over http", async () => {
    const instance = await protectedApp();
    const name = new URL(SITE).host;

    const secure = await instance.request(`http://${name}/login`, login(PASSWORD, { origin: SITE, "sec-fetch-site": "same-origin" }));
    const plain = await instance.request(`http://${name}/login`, login(PASSWORD, { origin: `http://${name}` }));

    expect([secure.status, plain.status]).toEqual([303, 303]);
    expect(secure.headers.get("set-cookie")).toContain("Secure");
    expect(plain.headers.get("set-cookie")).not.toContain("Secure");
  });
});

describe("a lost password", () => {
  it("lets the new one in at once, even after too many wrong attempts", async () => {
    const instance = await protectedApp();
    const visitor = createVisitor(instance, SITE);
    for (let attempt = 0; attempt < 6; attempt += 1) await visitor.post("/login", { password: "wrong" });

    const { password } = await resetAccess(createStore(harness.dataDir), { hasFixedPassword: false, settle: () => Promise.resolve() });

    expect((await visitor.post("/login", { password: password ?? "" })).status).toBe(303);
  });
});

describe("a lost password while people sign in", () => {
  it("leaves only the new one working, without a restart", async () => {
    const instance = await protectedApp({ env: { TRUST_PROXY: "1" } });
    await savePassword(harness.dataDir);
    const authenticator = new FakeAuthenticator();
    await addPasskey(await signedInVisitor(instance), authenticator, SITE);
    const visitors = Array.from({ length: 50 }, () => createVisitor(instance, SITE));

    const [result] = await Promise.all([
      resetAccess(createStore(harness.dataDir, { fs: { ...nodeFs, rename: renameWhenFree } }), { hasFixedPassword: false, settle: () => new Promise((resolve) => setTimeout(resolve, 300)) }),
      ...visitors.map((visitor, index) => (index % 2 === 0 ? enterWithPasskey(visitor, authenticator, SITE) : visitor.post("/login", { password: PASSWORD }))),
    ]);
    const inside = (await Promise.all(visitors.map(async (visitor) => (await visitor.get("/")).status))).filter((status) => status === 200);
    harness.advance(16 * 60_000);

    expect(result.removedPasskeys).toBe(1);
    expect(inside).toEqual([]);
    expect((await enterWithPasskey(createVisitor(instance, SITE), authenticator, SITE)).status).toBe(401);
    expect((await createVisitor(instance, SITE).post("/login", { password: PASSWORD })).status).toBe(400);
    expect((await createVisitor(instance, SITE).post("/login", { password: result.password ?? "" })).status).toBe(303);
  });
});
