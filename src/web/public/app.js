const THEME_KEY = "cinema-watch-theme";
const DEVICE_KEY = "cinema-watch-device";
const ARM_MS = 5000;
const RELOAD_CHECK_MS = 1000;
const RELOAD_RETRY_MS = 60000;
const IN_USE = "details[open], [data-preview-panel]:not([hidden]), [data-armed=true], [data-busy=true], input:focus, select:focus, textarea:focus";

function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) || "system";
  } catch {
    return "system";
  }
}

function applyTheme(choice) {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.themeChoice === choice));
  });
}

function bindTheme() {
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      const choice = button.dataset.themeChoice;
      try {
        localStorage.setItem(THEME_KEY, choice);
      } catch {
        return applyTheme(choice);
      }
      applyTheme(choice);
    });
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(readTheme()));
  applyTheme(readTheme());
}

function disarm(button) {
  button.dataset.armed = "false";
  const label = button.querySelector("[data-label]");
  if (label && button.dataset.idleLabel) label.textContent = button.dataset.idleLabel;
}

function bindFilePickers() {
  document.querySelectorAll("input[data-file-input]").forEach((input) => {
    const name = input.parentElement.querySelector("[data-file-name]");
    const show = () => {
      const [file] = input.files;
      name.textContent = file ? file.name : name.dataset.empty;
    };
    input.addEventListener("change", show);
    show();
  });
}

function bindConfirm() {
  document.querySelectorAll("button[data-confirm]").forEach((button) => {
    const label = button.querySelector("[data-label]");
    button.dataset.idleLabel = label ? label.textContent : "";
    let timer = 0;
    button.addEventListener("click", (event) => {
      if (button.dataset.armed === "true") return;
      event.preventDefault();
      button.dataset.armed = "true";
      if (label) label.textContent = button.dataset.confirm;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => disarm(button), ARM_MS);
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "Escape") disarm(button);
    });
  });
}

function showFavourite(form, favourite) {
  const button = form.querySelector("button");
  const label = favourite ? form.dataset.remove : form.dataset.add;
  form.dataset.favourite = String(favourite);
  form.action = form.action.replace(/\/(un)?favourite(?=\?|$)/, favourite ? "/unfavourite" : "/favourite");
  button.title = label;
  button.setAttribute("aria-label", label);
  button.querySelector("svg").classList.toggle("fill-current", favourite);
}

function bindFavourites() {
  document.querySelectorAll("form[data-favourite]").forEach((form) => {
    let saving = false;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (saving) return;
      saving = true;
      try {
        const response = await fetch(form.action, { method: "POST", headers: { accept: "application/json" }, redirect: "error" });
        if (!response.ok) throw new Error(String(response.status));
        showFavourite(form, form.dataset.favourite !== "true");
        saving = false;
      } catch {
        form.submit();
      }
    });
  });
}

function bindBusy() {
  document.querySelectorAll("form").forEach((form) => {
    form.addEventListener("submit", (event) => {
      if (event.defaultPrevented) return;
      const submitter = event.submitter;
      if (!submitter || submitter.dataset.armed === "false") return;
      submitter.dataset.busy = "true";
      window.setTimeout(() => submitter.setAttribute("disabled", "true"), 0);
    });
  });
}

function bindPreview() {
  document.querySelectorAll("button[data-preview]").forEach((button) => {
    button.addEventListener("click", async () => {
      const panel = button.closest("[data-preview-row]")?.querySelector("[data-preview-panel]");
      if (!panel) return;
      const open = panel.hidden;
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (!open || panel.dataset.loaded === "true") return;
      button.dataset.busy = "true";
      try {
        const response = await fetch(button.dataset.preview, { headers: { accept: "text/html" } });
        const parsed = new DOMParser().parseFromString(await response.text(), "text/html");
        panel.replaceChildren(...parsed.body.childNodes);
        panel.dataset.loaded = String(response.ok);
      } catch {
        panel.hidden = true;
        button.setAttribute("aria-expanded", "false");
      } finally {
        delete button.dataset.busy;
      }
    });
  });
}

function showSelectedDay() {
  document.querySelectorAll("[data-scroll-row]").forEach((row) => {
    const selected = row.querySelector("[aria-current]");
    if (selected) row.scrollLeft = selected.offsetLeft - (row.clientWidth - selected.clientWidth) / 2;
  });
}

function centerHalls() {
  const centred = new WeakSet();
  const observer = new ResizeObserver((entries) => {
    entries.forEach(({ target }) => {
      if (target.scrollWidth <= target.clientWidth || centred.has(target)) return;
      centred.add(target);
      target.scrollLeft = (target.scrollWidth - target.clientWidth) / 2;
    });
  });
  document.querySelectorAll(".hall-scroll").forEach((hall) => observer.observe(hall));
}

function bindMenus() {
  const openMenus = () => document.querySelectorAll("details[data-menu][open]");
  document.addEventListener("click", (event) => {
    openMenus().forEach((menu) => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    openMenus().forEach((menu) => {
      menu.open = false;
      menu.querySelector("summary").focus();
    });
  });
}

function revealInvalid() {
  document.addEventListener(
    "invalid",
    (event) => {
      for (let closed = event.target.closest("details:not([open])"); closed; closed = closed.parentElement.closest("details:not([open])")) closed.open = true;
    },
    true,
  );
}

async function postJson(url, body) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body), redirect: "error" });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function runAction(area, button, action) {
  const problem = area.querySelector("[role=alert]");
  problem.hidden = true;
  button.disabled = true;
  button.dataset.busy = "true";
  try {
    await action();
  } catch {
    problem.hidden = false;
  } finally {
    button.disabled = false;
    delete button.dataset.busy;
  }
}

function bindPasskeys() {
  const hasPasskeys = typeof window.PublicKeyCredential?.parseCreationOptionsFromJSON === "function";
  const supported = window.isSecureContext && hasPasskeys;
  document.querySelectorAll("[data-passkey-area]").forEach((area) => {
    area.hidden = !supported;
  });
  document.querySelectorAll("[data-passkey-blocked]").forEach((line) => {
    line.hidden = line.dataset.passkeyBlocked === "insecure" ? window.isSecureContext : !window.isSecureContext || hasPasskeys;
  });
  if (!supported) return;

  const login = document.querySelector("[data-passkey-login]");
  const enter = login?.querySelector("button");
  enter?.addEventListener("click", () =>
    runAction(login, enter, async () => {
      const options = await postJson("/login/passkey/options", {});
      const credential = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) });
      await postJson("/login/passkey", credential.toJSON());
      window.location.assign(login.dataset.passkeyLogin);
    }),
  );

  const form = document.querySelector("[data-passkey-form]");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void runAction(form, form.querySelector("button"), async () => {
      const options = await postJson("/settings/passkeys/options", {});
      const credential = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) });
      await postJson("/settings/passkeys", { name: form.elements.name.value, response: credential.toJSON() });
      window.location.assign("/settings?access=added");
    });
  });
}

function bindDestinationTests() {
  const form = document.getElementById("destination-test");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    const line = button.closest("[data-destination]").querySelector("[role=status]");
    button.disabled = true;
    button.dataset.busy = "true";
    const show = ({ ok, text }) => {
      line.dataset.ok = String(ok);
      line.textContent = text;
    };
    try {
      const response = await fetch(button.formAction, { method: "POST", headers: { accept: "application/json" }, redirect: "manual" });
      if (response.type === "opaqueredirect") return window.location.reload();
      show(await response.json());
    } catch {
      show({ ok: false, text: form.dataset.failed });
    } finally {
      button.disabled = false;
      delete button.dataset.busy;
    }
  });
}

function bindDestinationFields() {
  document.querySelectorAll("input[data-removes]").forEach((box) => {
    const name = document.getElementById(box.dataset.removes);
    const sync = () => {
      name.disabled = box.checked;
    };
    box.addEventListener("change", sync);
    sync();
  });
  document.querySelectorAll("[data-together]").forEach((area) => {
    const fields = [...area.querySelectorAll("input, textarea")];
    const sync = () => {
      const isUsed = fields.some((field) => field.value.trim() !== "");
      fields.forEach((field) => {
        field.required = isUsed;
      });
    };
    area.addEventListener("input", sync);
    sync();
  });
}

const canReceiveAlerts = window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function subscribe(applicationServerKey) {
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey };
  try {
    return await pushManager.subscribe(options);
  } catch (error) {
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    return pushManager.subscribe(options);
  }
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration?.pushManager.getSubscription();
}

function rememberDevice(endpoint) {
  localStorage.setItem(DEVICE_KEY, endpoint);
  document.querySelector("[data-device-area]")?.remove();
}

function clearProblem(id) {
  document.getElementById(`destinationName-${id}`)?.closest("[data-destination]").querySelector("[role=status]").replaceChildren();
  const notice = document.getElementById("not-receiving");
  notice?.querySelector(`[data-destination-id="${id}"]`)?.remove();
  if (notice && !notice.querySelector("li")) notice.remove();
}

async function renewDevice(endpoint, { id, key }) {
  if (Notification.permission !== "granted") return;
  const current = await currentSubscription();
  if (current?.endpoint === endpoint) await current.unsubscribe();
  const subscription = await subscribe(key);
  await postJson("/devices/renew", { endpoint, subscription });
  rememberDevice(subscription.endpoint);
  clearProblem(id);
}

async function keepDevice() {
  const current = (await currentSubscription())?.endpoint;
  const endpoints = [current, localStorage.getItem(DEVICE_KEY)].filter(Boolean);
  for (const endpoint of endpoints) {
    const answer = await postJson("/devices/state", { endpoint });
    if (answer.state === "listening" && endpoint === current) return rememberDevice(endpoint);
    if (answer.state !== "unknown") return renewDevice(endpoint, answer);
  }
  localStorage.removeItem(DEVICE_KEY);
}

function bindDevice() {
  const area = document.querySelector("[data-device-area]");
  if (!area) return;
  const form = document.getElementById("device-form");
  const problem = area.querySelector("[role=alert]");
  area.querySelector("[data-device-fields]").hidden = !canReceiveAlerts;
  area.querySelector("[data-device-blocked]").hidden = canReceiveAlerts;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void runAction(area, event.submitter, async () => {
      problem.textContent = form.dataset.denied;
      if ((await Notification.requestPermission()) !== "granted") throw new Error("denied");
      problem.textContent = form.dataset.failed;
      const previous = localStorage.getItem(DEVICE_KEY) ?? "";
      const { key } = await postJson("/devices/state", { endpoint: previous });
      const subscription = await subscribe(key);
      await postJson("/devices", { name: form.elements.name.value, subscription, previous });
      localStorage.setItem(DEVICE_KEY, subscription.endpoint);
      window.location.assign("/settings?device=added#alerts");
    });
  });
}

function bindKeepDevice() {
  if (!canReceiveAlerts || !document.querySelector("header nav")) return;
  navigator.locks.request(DEVICE_KEY, keepDevice).catch(() => undefined);
}

function bindReload() {
  const { reloadAfter, reloadPath } = document.body.dataset;
  if (reloadAfter === undefined) return;
  let due = Date.now() + Number(reloadAfter);
  let leavingUntil = 0;
  const isInUse = () => document.hidden || Date.now() < leavingUntil || document.querySelector(IN_USE) !== null;
  document.addEventListener("click", (event) => {
    if (event.target.closest("a[href]")) leavingUntil = Date.now() + RELOAD_RETRY_MS;
  });
  const reload = async () => {
    if (Date.now() < due || isInUse()) return;
    due = Date.now() + RELOAD_RETRY_MS;
    const isUp = await fetch("/health").then(({ ok }) => ok, () => false);
    if (!isUp || isInUse()) return;
    history.replaceState(null, "", reloadPath + window.location.hash);
    window.location.reload();
  };
  window.setInterval(() => void reload(), RELOAD_CHECK_MS);
}

window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  document.querySelectorAll("[data-busy]").forEach((button) => {
    button.removeAttribute("disabled");
    delete button.dataset.busy;
  });
});

bindTheme();
bindFilePickers();
bindConfirm();
bindFavourites();
bindPasskeys();
bindDestinationTests();
bindDestinationFields();
bindDevice();
bindKeepDevice();
bindReload();
bindBusy();
bindPreview();
bindMenus();
showSelectedDay();
centerHalls();
revealInvalid();
