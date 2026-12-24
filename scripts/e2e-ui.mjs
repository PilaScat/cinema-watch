import { spawn } from "node:child_process";
import { createECDH, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.argv[2] ?? "http://localhost:8792";
const huntId = process.argv[3];
const password = process.env.E2E_PASSWORD ?? "a long enough password";
const edgePath = process.env.EDGE ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const port = 9400 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), "cinema-watch-e2e-"));
const edge = spawn(edgePath, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu"], { stdio: "ignore" });
const results = [];
const problems = [];
const workers = [];

async function devtools() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      return await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error("Edge non risponde");
}

const socket = new WebSocket((await devtools()).webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
let nextId = 0;
const waiting = new Map();
socket.addEventListener("message", (message) => {
  const data = JSON.parse(message.data);
  if (data.id && waiting.has(data.id)) {
    waiting.get(data.id)(data);
    waiting.delete(data.id);
    return;
  }
  if (data.method === "ServiceWorker.workerRegistrationUpdated") workers.push(...data.params.registrations.filter(({ scopeURL }) => scopeURL === `${base}/`).map(({ registrationId }) => registrationId));
  if (data.method === "Runtime.exceptionThrown") problems.push(data.params.exceptionDetails.text);
  if (data.method === "Log.entryAdded" && data.params.entry.level === "error") problems.push(data.params.entry.text);
});

function send(method, params = {}, sessionId) {
  nextId += 1;
  socket.send(JSON.stringify({ id: nextId, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((resolve) => waiting.set(nextId, resolve));
}

const { result: target } = await send("Target.createTarget", { url: "about:blank" });
const { result: attached } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
const session = attached.sessionId;
await send("Page.enable", {}, session);
await send("Runtime.enable", {}, session);
await send("Log.enable", {}, session);
await send("Network.enable", {}, session);
await send("Network.setCookie", { name: "language", value: "it", url: base }, session);
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, session);

async function evaluate(expression) {
  const { result } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
  if (result.exceptionDetails) throw new Error(`${expression}: ${result.exceptionDetails.text}`);
  return result.result.value;
}

async function call(fn, ...args) {
  const { result: global } = await send("Runtime.evaluate", { expression: "globalThis" }, session);
  const { result } = await send(
    "Runtime.callFunctionOn",
    { functionDeclaration: fn.toString(), objectId: global.result.objectId, arguments: args.map((value) => ({ value })), awaitPromise: true, returnByValue: true },
    session,
  );
  if (result.exceptionDetails) throw new Error(`${fn.toString().slice(0, 80)}: ${result.exceptionDetails.text}`);
  return result.result.value;
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 600));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if ((await evaluate("document.readyState")) === "complete") return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function open(path) {
  await send("Page.navigate", { url: base + path }, session);
  await settle();
}

async function clickBack() {
  await call(() => [...document.querySelectorAll("a")].find((link) => link.textContent.includes("Indietro")).click());
  await settle();
}

async function click(selector) {
  await call((target) => document.querySelector(target).click(), selector);
  await settle();
}

function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
}

async function until(expression) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await evaluate(expression)) return true;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

async function fillPassword(fields) {
  await call((names, value) => {
    for (const name of names.split(",")) document.querySelector(`main input[name=${name}]`).value = value;
    document.querySelector("main form[method=post]").requestSubmit();
  }, fields, password);
  await settle();
}

const here = () => evaluate("location.pathname + location.search");

async function signIn() {
  const wanted = "/theatres/uci-cinemas-verona";
  await open(wanted);
  const isNew = (await evaluate("location.pathname")) === "/setup";
  await fillPassword(isNew ? "password,repeat" : "password");
  check(isNew ? "password creata alla prima apertura, poi la pagina richiesta" : "accesso con la password, poi la pagina richiesta", (await here()) === wanted, await here());

  await send("WebAuthn.enable", {}, session);
  await send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }, session);
  await open("/settings");
  await call(() => {
    document.querySelector("#passkey-name").value = "E2E passkey";
    document.querySelector("form[data-passkey-form]").requestSubmit();
  });
  check("passkey aggiunta dalle Impostazioni", (await until("location.search === '?access=added'")) && (await evaluate("document.querySelector('#access').textContent.includes('E2E passkey')")));

  await click("form[action='/logout'] button");
  check("Esci porta all'accesso", (await evaluate("location.pathname")) === "/login", await here());
  await open(wanted);
  await evaluate("document.querySelector('[data-passkey-login] button').click()");
  check("accesso con la passkey, poi la pagina richiesta", await until(`location.pathname === ${JSON.stringify(wanted)}`), await here());
  await settle();

  await open("/settings");
  const remove = "form[action^='/settings/passkeys/'][action$='/delete'] button";
  await click(remove);
  await click(remove);
  check("passkey eliminata, questo dispositivo resta dentro", (await evaluate("location.search")) === "?access=deleted" && !(await evaluate("document.querySelector('#access').textContent.includes('E2E passkey')")), await here());
}

async function moviesAt(theatre) {
  return call(async (slug) => (await fetch(`/api/movies?theatres=${slug}`)).json(), theatre);
}

async function addAndDeleteHunt(label, theatre) {
  await open("/hunts/new");
  const offered = await call((value) => [...document.querySelectorAll("input[name=theatre]")].some((box) => box.value === value), theatre);
  check(`${label}: cinema nel form`, offered, offered ? "" : "elenco dei cinema non pronto");
  if (!offered) return;
  const filtered = await call((value) => {
    const filter = document.querySelector("[data-theatre-filter]");
    const box = [...document.querySelectorAll("input[name=theatre]")].find((input) => input.value === value);
    filter.value = box.closest("[data-theatre-row]").dataset.search;
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    const shown = [...document.querySelectorAll("[data-theatre-row]")].filter((row) => row.checkVisibility()).length;
    const visible = box.checkVisibility();
    filter.value = "";
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    return { shown, visible };
  }, theatre);
  check(`${label}: elenco dei cinema filtrato`, filtered.visible && filtered.shown < 10, JSON.stringify(filtered));
  await call(
    (name, value) => {
      document.querySelector("input[name=name]").value = name;
      document.querySelectorAll("details").forEach((details) => {
        details.open = true;
      });
      const box = [...document.querySelectorAll("input[name=theatre]")].find((input) => input.value === value);
      box.checked = true;
      box.dispatchEvent(new Event("change", { bubbles: true }));
    },
    label,
    theatre,
  );
  const [first] = await moviesAt(theatre);
  const movie = first?.slug ?? "";
  const movieListed = () => call((value) => value !== "" && [...document.querySelectorAll("select[name=movieListed] option")].some((option) => option.value === value), movie);
  for (let attempt = 0; attempt < 40 && !(await movieListed()); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  const chosen = await evaluate("document.querySelector('[data-chosen-theatres]').innerText.trim()");
  check(`${label}: cinema scelto in alto`, chosen !== "", chosen);
  const listed = await evaluate("[...document.querySelectorAll('select[name=movieListed] option')].map((o) => o.value).filter(Boolean)");
  check(`${label}: menu dei film ricaricato dal cinema scelto`, listed.includes(movie), listed.join(", "));
  await call(
    (value) => {
      const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      document.querySelector("select[name=movieListed]").value = value;
      document.querySelector("input[name=windowKind][value=fixed]").checked = true;
      document.querySelector("input[name=windowFrom]").value = day;
      document.querySelector("input[name=windowTo]").value = day;
    },
    movie,
  );
  await evaluate("document.querySelector('form[action=\"/hunts\"]').requestSubmit()");
  await settle();
  const added = (await evaluate("location.search")) === "?saved=1" && (await evaluate("document.querySelector('h1').textContent")) === label && (await evaluate("document.body.innerText")).includes("Caccia salvata.");
  check(`${label}: caccia aggiunta dal form`, added, added ? "" : await evaluate("location.pathname + ' ' + document.body.innerText.slice(0, 120)"));
  if (!added) return;
  await click("form[action$='/pause'] button");
  check(`${label}: Metti in pausa`, (await evaluate("document.body.innerText")).includes("In pausa"));
  await click("form[action$='/resume'] button");
  check(`${label}: Riattiva dalla pausa`, !(await evaluate("document.body.innerText")).includes("In pausa"));
  await call(() => document.querySelector("form[action$='/delete']").closest("details").setAttribute("open", ""));
  await click("form[action$='/delete'] button[data-confirm]");
  const armed = await evaluate("document.querySelector(\"form[action$='/delete'] button\").dataset.armed");
  await click("form[action$='/delete'] button[data-confirm]");
  check(`${label}: Elimina si arma al primo clic`, armed === "true");
  check(`${label}: Elimina conferma al secondo clic`, (await evaluate("location.pathname")) === "/" && !(await call((name) => document.body.innerText.includes(name), label)));
}

await signIn();
await addAndDeleteHunt("E2E UCI Verona", "uci-cinemas-verona");
await addAndDeleteHunt("E2E Notorious Merlata", "webtic-5779");

if (huntId) {
  await open(`/hunts/${huntId}`);
  const followed = await evaluate("document.querySelector('#showings a[href^=\"/showings/\"]')?.getAttribute('href') ?? ''");
  check("la caccia di prova segue uno spettacolo", followed !== "", followed);
  await open(`/hunts/${huntId}/zone?performance=${/showings\/([\d-]+)/.exec(followed)?.[1] ?? ""}`);
  await evaluate("document.querySelector('.hall-svg:not(.hidden) rect[data-seat=\"G/5\"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
  await evaluate("document.querySelector('.hall-svg:not(.hidden) rect[data-seat=\"J/16\"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
  const picked = await evaluate("({ rows: document.querySelector('input[name=rows]').value, from: document.querySelector('input[name=seatFrom]').value, to: document.querySelector('input[name=seatTo]').value })");
  check("zona scelta cliccando sulla pianta", picked.rows.replace(/\s/g, "") === "G,H,J" && picked.from === "5" && picked.to === "16", JSON.stringify(picked));
  await evaluate("document.querySelector('input[name=rows]').closest('form').requestSubmit()");
  await settle();
  check("zona salvata", (await evaluate("document.body.innerText")).includes("G, H, J") || (await evaluate("document.body.innerText")).includes("G,H,J"));

  await open(`/hunts/${huntId}`);
  const showingLink = await evaluate("document.querySelector('#showings a[href^=\"/showings/\"]')?.getAttribute('href') ?? ''");
  if (showingLink) {
    await open(showingLink);
    const hall = await evaluate("(() => { const box = [...document.querySelectorAll('.hall-scroll')].find((item) => item.checkVisibility()); const seat = box.querySelector('rect[data-seat]').getBoundingClientRect(); return { seat: Math.round(seat.width), scrolls: box.scrollWidth > box.clientWidth, centred: box.scrollLeft > 0, page: document.documentElement.scrollWidth <= innerWidth }; })()");
    check("pianta sul telefono: posti da almeno 28 px, scorre da sola", hall.seat >= 28 && hall.scrolls && hall.centred && hall.page, JSON.stringify(hall));
    check("lo spettacolo di una caccia accende Cacce", (await evaluate("document.querySelector('nav a[aria-current=page]').getAttribute('href')")) === "/");
    await clickBack();
    check("Indietro dallo spettacolo torna alla caccia", (await evaluate("location.pathname + location.hash")) === `/hunts/${huntId}#showings`, await evaluate("location.href"));
  }

  await open(`/hunts/${huntId}?saved=1`);
  await evaluate("document.querySelector('details[data-menu]').open = true; window.isSamePage = true; { const now = Date.now; Date.now = () => now() + 86_400_000; }");
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  const waits = await evaluate("window.isSamePage === true");
  await evaluate("document.querySelector('details[data-menu]').open = false");
  const isFresh = await until("window.isSamePage === undefined && document.readyState === 'complete'");
  check("dopo il giro la pagina si ricarica, ma non con un menu aperto", waits && isFresh, JSON.stringify({ waits, isFresh }));
  check("dopo la ricarica «Caccia salvata.» non ricompare", (await here()) === `/hunts/${huntId}` && !(await evaluate("document.body.innerText")).includes("Caccia salvata."), await here());

  await open("/");
  await click(`form[action='/hunts/${huntId}/mute'] button`);
  check("Silenzia dalla home", (await evaluate("document.body.innerText")).includes("Silenziata fino alle"));
  await click(`form[action='/hunts/${huntId}/resume'] button`);
  check("Riattiva dalla home", !(await evaluate("document.body.innerText")).includes("Silenziata fino alle"));
}

const showing = await moviesAt("uci-cinemas-verona");
const wanted = showing.find((movie) => /^[a-z]{6,}/i.test(movie.title)) ?? showing[0];
await open(`/search?q=${encodeURIComponent(wanted.title.slice(0, 6))}`);
check("il vecchio indirizzo della ricerca porta ai cinema", (await evaluate("location.pathname")) === "/theatres");
const foundHref = await call(
  (slug) => ([...document.querySelectorAll("main a")].find((a) => a.getAttribute("href").includes(`movie=${slug}`)) ? `/theatres?movie=${slug}` : [...document.querySelectorAll("main a")].some((a) => a.getAttribute("href").includes(`/movies/${slug}`)) ? location.pathname + location.search : ""),
  wanted.slug,
);
check("ricerca con parte del titolo", foundHref !== "", wanted.title);
await open(foundHref);
const filmLink = `a[href^='/theatres/uci-cinemas-verona/movies/${wanted.slug}?from=']`;
check("cinema del film scelto dalla ricerca", await call((selector) => Boolean(document.querySelector(selector)), filmLink), wanted.title);
const searchPage = await evaluate("location.pathname + location.search");
await click(filmLink);
await clickBack();
check("Indietro dal film torna alla ricerca", (await evaluate("location.pathname + location.search")) === searchPage, await evaluate("location.href"));

await open("/theatres/uci-cinemas-verona");
const star = "document.querySelector('form[data-favourite]')";
await evaluate(`${star}.requestSubmit()`);
await new Promise((resolve) => setTimeout(resolve, 500));
check("stella accesa sul posto", (await evaluate(`${star}.dataset.favourite`)) === "true" && (await evaluate(`${star}.querySelector("button").disabled`)) === false);
await open("/theatres");
check("Preferiti in cima all'elenco", (await evaluate("document.querySelector('main h2').textContent")) === "Preferiti");
await evaluate(`${star}.requestSubmit()`);
await new Promise((resolve) => setTimeout(resolve, 500));
await open("/theatres");
check("stella spenta sul posto", (await evaluate("document.querySelector('main h2')?.textContent ?? ''")) !== "Preferiti");

await open("/log");
const log = await evaluate("(() => { const badges = [...document.querySelectorAll('main li time')].map((time) => time.parentElement.querySelector('span span').textContent); return { events: badges.length, rounds: badges.filter((label) => label === 'Giro').length, days: document.querySelectorAll('main h2').length }; })()");
check("Registro senza i giri, al massimo 50 righe, divise per giorno", log.rounds === 0 && log.events <= 50 && (log.events === 0 || log.days > 0), JSON.stringify(log));
await evaluate("(() => { const kind = document.querySelector('select[name=kind]'); kind.value = 'round'; kind.form.requestSubmit(); })()");
await settle();
check("giri nel Registro col tipo Giro", (await evaluate("document.querySelectorAll('main li time').length")) > 0);

await open("/tickets");
if (await evaluate("document.querySelector('img[src$=\"card.png\"]') !== null")) {
  const order = await evaluate("document.querySelector('img[src$=\"card.png\"]').compareDocumentPosition(document.querySelector('#pdf')) === Node.DOCUMENT_POSITION_FOLLOWING");
  const inSight = await evaluate("[...document.querySelector('details[data-menu]').parentElement.children].filter((item) => item.checkVisibility()).length");
  await evaluate("document.querySelector('details[data-menu]').parentElement.lastElementChild.querySelector('summary').click()");
  check("biglietti prima del caricamento, Elimina nel menu", order && inSight <= 4 && (await evaluate("document.querySelector('details[data-menu] form[action$=\"/delete\"]').checkVisibility()")), String(inSight));
}

if (huntId) {
  await open(`/hunts/${huntId}`);
  const showingHref = await evaluate("[...document.querySelectorAll('a[href^=\"/showings/\"]')].at(-1)?.getAttribute('href') ?? ''");
  if (showingHref !== "") {
    await open(showingHref);
  }
  if (showingHref !== "" && (await evaluate("document.querySelector('a[href*=\"/calendar.ics\"]') !== null"))) {
    await click("details[data-menu] summary");
    const calendar = await evaluate("(async () => { const google = document.querySelector('a[href^=\"https://calendar.google.com/\"]'); const file = document.querySelector('a[href*=\"/calendar.ics\"]'); const text = await (await fetch(file.href)).text(); return { visible: google.checkVisibility() && file.checkVisibility(), dates: new URL(google.href).searchParams.get('dates'), file: text.startsWith('BEGIN:VCALENDAR') && text.includes('DTEND:') }; })()");
    check("spettacolo nel calendario: Google Calendar e file .ics", calendar.visible && calendar.file && /^\d{8}T\d{6}\/\d{8}T\d{6}$/.test(calendar.dates), JSON.stringify(calendar));
  }
}

await open("/settings");
await evaluate("document.querySelector('a[href=\"#cinemas\"]').click()");
await new Promise((resolve) => setTimeout(resolve, 200));
const jump = await evaluate("(() => { const group = document.querySelector('#cinemas').getBoundingClientRect(); const save = [...document.querySelectorAll('form[action=\"/settings\"] button')].at(-1).getBoundingClientRect(); const nav = document.querySelector('header nav').getBoundingClientRect(); return { top: Math.round(group.top), save: Math.round(save.bottom), nav: Math.round(nav.top) }; })()");
check("indice delle Impostazioni e Salva sempre in vista", jump.top >= 0 && jump.top < 60 && jump.save <= jump.nav && jump.save > 0, JSON.stringify(jump));

await open("/settings");
const pairing = await evaluate(`(() => {
  const [name, address] = [document.querySelector("[name=destinationName]"), document.querySelector("[name=destinations]")];
  const type = (field, value) => {
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return [name.validity.valid, address.validity.valid].join();
  };
  return [type(name, "Casa"), type(address, "ntfy://casa"), type(name, ""), type(address, "")].join(" ");
})()`);
check("destinazione nuova: nome e indirizzo insieme o niente", pairing === "true,false true,true false,true true,true", pairing);

await open("/settings");
await evaluate("document.querySelector('form[action=\"/settings\"]').requestSubmit()");
await settle();
check("Impostazioni salvate dal form", (await evaluate("location.search")) === "?saved=1", await evaluate("document.body.innerText.slice(0, 80)"));

function fakeSubscriptions(tokens) {
  const device = createECDH("prime256v1");
  device.generateKeys();
  const keys = { p256dh: device.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") };
  return Object.fromEntries(tokens.map((token) => [token, { endpoint: `https://fcm.googleapis.com/fcm/send/${token}`, keys }]));
}

async function holdWorkerRequests() {
  await send("ServiceWorker.startWorker", { scopeURL: `${base}/` }, session);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const { result } = await send("Target.getTargets");
    const worker = result.targetInfos.find(({ type, url }) => type === "service_worker" && url === `${base}/sw.js`);
    if (worker) {
      const { result: held } = await send("Target.attachToTarget", { targetId: worker.targetId, flatten: true });
      await send("Fetch.enable", { patterns: [{ urlPattern: `${base}/*` }] }, held.sessionId);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

async function addDevice() {
  const subscriptions = fakeSubscriptions(["e2e-first", "e2e-second"]);
  const source = `{
    const answers = ${JSON.stringify(subscriptions)};
    const held = () => {
      const token = localStorage.getItem("fake-token");
      return token ? { ...answers[token], unsubscribe: async () => localStorage.removeItem("fake-token") } : null;
    };
    PushManager.prototype.getSubscription = async () => held();
    PushManager.prototype.subscribe = async () => {
      if (!held()) localStorage.setItem("fake-token", localStorage.getItem("fake-next") ?? "e2e-first");
      return held();
    };
  }`;
  const shown = "navigator.serviceWorker.ready.then((worker) => worker.getNotifications()).then((list) => list.map(({ title, body, data }) => [title, body, data.path].join(' | ')).join())";
  const submit = () =>
    call(() => {
      const field = document.querySelector("#deviceName");
      field.closest("details").open = true;
      field.value = "Telefono E2E";
      field.form.requestSubmit(document.querySelector("button[form=device-form]"));
    });
  const row = "[...document.querySelectorAll('[data-destination]')].find((item) => item.querySelector('input')?.value === 'Telefono E2E')";

  await send("Page.addScriptToEvaluateOnNewDocument", { source }, session);
  await send("Browser.setPermission", { permission: { name: "notifications" }, setting: "denied", origin: base });
  await open("/settings");
  await submit();
  check("telefono: se il browser blocca le notifiche lo dice", await until("document.querySelector('[data-device-area] [role=alert]').checkVisibility()"), await evaluate("document.querySelector('[data-device-area] [role=alert]').textContent"));

  await send("Browser.setPermission", { permission: { name: "notifications" }, setting: "granted", origin: base });
  await open("/settings");
  await submit();
  const isAdded = (await until("location.search === '?device=added'")) && (await until(`Boolean(${row}) && document.querySelector('[data-device-area]') === null`));
  check("telefono aggiunto fra le destinazioni, e non si offre più di aggiungerlo", isAdded, await here());
  if (!isAdded) return;

  await send("ServiceWorker.enable", {}, session);
  await until("navigator.serviceWorker.ready.then(({ active }) => active.state === 'activated')");
  const isAppSilent = await holdWorkerRequests();
  const message = { title: "E2E", body: "Nuovi spettacoli", path: "/theatres" };
  const answers = [];
  for (let attempt = 0; attempt < 20 && (await evaluate(shown)) === ""; attempt += 1) {
    answers.push(await send("ServiceWorker.deliverPushMessage", { origin: base, registrationId: workers.at(-1) ?? "0", data: JSON.stringify(message) }, session));
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  check("telefono: l'avviso che arriva si vede anche se l'app non risponde, con la pagina da aprire", isAppSilent && (await evaluate(shown)).startsWith("E2E | Nuovi spettacoli | /theatres"), JSON.stringify([await evaluate(shown), isAppSilent, workers, answers.at(-1)]));

  await evaluate("localStorage.removeItem('fake-token'); localStorage.setItem('fake-next', 'e2e-second')");
  await open("/log");
  check("telefono: l'iscrizione cambiata si rinnova da una pagina qualsiasi", await until("(localStorage.getItem('cinema-watch-device') ?? '').endsWith('/e2e-second')"));
  const renewed = await call(async (endpoint) => (await (await fetch("/devices/state", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint }) })).json()).state, subscriptions["e2e-second"].endpoint);
  check("telefono: dopo il rinnovo riceve con la nuova iscrizione", renewed === "listening", renewed);

  await open("/settings");
  await evaluate(`${row}.querySelector("input[name=removeDestination]").click()`);
  await evaluate("document.querySelector('form[action=\"/settings\"]').requestSubmit()");
  await settle();
  check("telefono eliminato, e si può aggiungere di nuovo", (await evaluate(`${row} === undefined`)) && (await evaluate("document.querySelector('[data-device-area]') !== null")));
}

await addDevice();

async function saveHome(home, radius) {
  await open("/settings");
  await call(
    (position, kilometres) => {
      document.querySelector("input[name=home]").value = position;
      document.querySelector("input[name=radiusKm]").value = kilometres;
      document.querySelector('form[action="/settings"]').requestSubmit();
    },
    home,
    radius,
  );
  await settle();
}

await saveHome("45.4384, 10.9916", "60");
await open("/theatres");
const firstTheatre = await evaluate("document.querySelector('a[href^=\"/theatres/\"] .font-semibold')?.textContent ?? ''");
check("cinema ordinati per distanza da casa", firstTheatre === "UCI Cinemas Verona" && (await evaluate("document.body.innerText")).includes("Entro 60 km"), firstTheatre);
await saveHome("", "");

await open("/settings");
await click("button[data-theme-choice=dark]");
const darkNow = await evaluate("document.documentElement.classList.contains('dark')");
await open("/");
check("tema scuro scelto e mantenuto dopo il cambio pagina", darkNow && (await evaluate("document.documentElement.classList.contains('dark')")));
await open("/settings");
await click("button[data-theme-choice=light]");
check("tema chiaro", !(await evaluate("document.documentElement.classList.contains('dark')")));
await click("button[name=language][value=en]");
check("lingua cambiata dalle Impostazioni", (await evaluate("document.documentElement.lang")) === "en" && (await evaluate("location.pathname")) === "/settings");
const menu = await evaluate("(() => { const links = [...document.querySelectorAll('header nav a')].map((a) => a.getBoundingClientRect()); return { count: links.length, inside: links.every((box) => box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight) }; })()");
check("menu del telefono tutto visibile", menu.count === 4 && menu.inside, JSON.stringify(menu));
check("nessun errore in console", problems.length === 0, problems.join(" | "));

console.log(JSON.stringify(results, null, 1));
socket.close();
edge.kill();
process.exit(results.every((result) => result.ok) ? 0 : 1);
