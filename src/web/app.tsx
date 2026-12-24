import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { etag } from "hono/etag";
import { HTTPException } from "hono/http-exception";
import { languageDetector } from "hono/language";
import { NONCE, secureHeaders } from "hono/secure-headers";
import type { Child } from "hono/jsx";
import { createAccess, type AccessState } from "../access/access.js";
import { createPasskeys } from "../access/passkeys.js";
import { FALLBACK_LOCALE, isLocale, LOCALES } from "../i18n/index.js";
import { createStore } from "../store.js";
import { MAX_PDF_BYTES } from "../tickets/pdf-text.js";
import type { Watcher } from "../watcher.js";
import { createAssets, type Assets } from "./assets.js";
import { createLockout, fixedPasswordOf, hostAllowed, loadSecret, userHandleOf } from "./auth.js";
import { Notice } from "./components.js";
import { Layout, type PageContext, type Section } from "./layout.js";
import { RESET_COMMAND } from "./parts/access.js";
import { hereOf, withFrom } from "./parts/navigation.js";
import { registerAccessRoutes } from "./routes/access.js";
import { registerBrowseRoutes } from "./routes/browse.js";
import { registerDeviceRoutes } from "./routes/devices.js";
import { registerHomeRoutes } from "./routes/home.js";
import { registerHuntZoneRoutes } from "./routes/hunt-zone.js";
import { registerHuntsRoutes } from "./routes/hunts.js";
import { registerLogRoutes } from "./routes/log.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { registerTicketsRoutes } from "./routes/tickets.js";
import { createSession, type AccessServices } from "./session.js";
import { statusOf } from "./status.js";
import { copy, withLocale } from "./i18n.js";

export interface AppDeps {
  watcher: Watcher;
  version: string;
  dataDir: string;
  env: NodeJS.ProcessEnv;
  now?: () => number;
  publicDir?: string;
  assetsDir?: string;
  fetch?: typeof fetch;
}

export interface AppEnv {
  Variables: {
    secureHeadersNonce?: string;
    access?: AccessState;
    assets?: Assets;
    signedIn?: boolean;
    language?: string;
  };
}

const BODY_LIMIT = 1024 * 1024;
const PDF_BODY_LIMIT = MAX_PDF_BYTES + 64 * 1024;
const PDF_UPLOAD_PATH = "/tickets/read";
const LANGUAGE_COOKIE = "language";
const LANGUAGE_DAYS = 365;
const PUBLIC_PATHS = [/^\/health$/, /^\/sw\.js$/, /^\/assets\//, /^\/manifest\.webmanifest$/];
const SIGN_IN_PATHS = [/^\/api\/status$/, /^\/login$/, /^\/login\/passkey$/, /^\/login\/passkey\/options$/, /^\/setup$/];
const ASSET_NAME = /^[A-Za-z0-9-]+\.(png|svg|ttf|css|js)$/;
const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
};

const defaultPublicDir = fileURLToPath(new URL("../public/", import.meta.url));
const defaultAssetsDir = fileURLToPath(new URL("../../assets/", import.meta.url));

export function pageContext(c: Context<AppEnv>, deps: AppDeps): PageContext {
  return {
    nonce: c.get("secureHeadersNonce") ?? "",
    version: deps.version,
    latestVersion: deps.watcher.state().latestVersion,
    signedOut: c.get("signedIn") !== true,
    languageChoice: chosenLanguage(c),
    assetUrl: (name) => c.get("assets")?.url(name) ?? `/assets/${name}`,
  };
}

function chosenLanguage(c: Context<AppEnv>): PageContext["languageChoice"] {
  const chosen = getCookie(c, LANGUAGE_COOKIE);
  return isLocale(chosen) ? chosen : "auto";
}

export function renderPage(c: Context<AppEnv>, deps: AppDeps, page: { title: string; section: Section; body: Child; status?: 200 | 400 | 404 | 500; reloadAfter?: number | null }) {
  const { reloadAfter = null } = page;
  const reload = reloadAfter === null ? null : { after: reloadAfter, path: withoutNotices(new URL(c.req.url)) };
  return c.html(
    <Layout title={page.title} section={page.section} context={pageContext(c, deps)} reload={reload}>
      {page.body}
    </Layout>,
    page.status ?? 200,
  );
}

const ONE_TIME_NOTICES = ["saved", "sent"];

function withoutNotices(url: URL): string {
  const cleaned = new URL(url);
  for (const notice of ONE_TIME_NOTICES) cleaned.searchParams.delete(notice);
  return `${cleaned.pathname}${cleaned.search}`;
}

export function backTo(c: Context<AppEnv>, fallback = "/"): Response {
  const referer = c.req.header("referer");
  let target = fallback;
  if (referer) {
    try {
      const url = new URL(referer);
      if (url.host === new URL(c.req.url).host) target = withoutNotices(url);
    } catch {
      target = fallback;
    }
  }
  return c.redirect(target, 303);
}

function arrivedOverHttps(c: Context<AppEnv>, publicUrl: string | null): boolean {
  const url = new URL(c.req.url);
  if (url.protocol === "https:" || c.req.header("x-forwarded-proto") === "https") return true;
  const origin = c.req.header("origin") ?? "";
  if (URL.canParse(origin)) return new URL(origin).protocol === "https:";
  if (publicUrl === null) return false;
  const configured = new URL(publicUrl);
  return configured.protocol === "https:" && configured.host === url.host;
}

function clientIp(c: Context<AppEnv>, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim();
    if (forwarded) return forwarded;
  }
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? "local";
}

async function accessServicesOf(deps: AppDeps, now: () => number): Promise<AccessServices> {
  const secret = await loadSecret(deps.dataDir);
  const access = createAccess(createStore(deps.dataDir), await fixedPasswordOf(deps.env.UI_PASSWORD, secret));
  const isSecure = (c: Context<AppEnv>): boolean => arrivedOverHttps(c, deps.watcher.config().settings.publicUrl);
  const addressOf = (c: Context<AppEnv>): string => clientIp(c, deps.env.TRUST_PROXY === "1");
  return {
    access,
    passkeys: createPasskeys({ access, secret, userHandle: userHandleOf(secret), now }),
    lockout: createLockout(now),
    session: createSession({ secret, now, isSecure }),
    addressOf,
    attemptOf: (c) => `${addressOf(c)} ${c.get("access")?.sessionKey.toString("base64url") ?? ""}`,
    isSecure,
  };
}

async function warnAboutAccess({ watcher }: AppDeps, access: AccessServices["access"]): Promise<void> {
  const { mode } = await access.state();
  if (mode === "setup") watcher.logger.warn("no password yet: whoever opens the app first creates it");
  if (mode === "recovery") watcher.logger.warn(`access.json has no usable password: run ${RESET_COMMAND}`);
}

export async function createApp(deps: AppDeps): Promise<Hono<AppEnv>> {
  const app = new Hono<AppEnv>();
  const now = deps.now ?? Date.now;
  const services = await accessServicesOf(deps, now);
  const { access, session } = services;
  const publicDir = deps.publicDir ?? defaultPublicDir;
  const assetsDir = deps.assetsDir ?? defaultAssetsDir;
  const assets = await createAssets(publicDir);
  await warnAboutAccess(deps, access);

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", NONCE],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https://storage.googleapis.com", "https://secure.webtic.it", "https://www.thespacecinema.it", "https://cdn.18tickets.net"],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        objectSrc: ["'none'"],
      },
      referrerPolicy: "same-origin",
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
    }),
  );
  app.use(languageDetector({ order: ["cookie", "header"], lookupCookie: LANGUAGE_COOKIE, supportedLanguages: [...LOCALES], fallbackLanguage: FALLBACK_LOCALE, caches: false }));
  app.use((c, next) => {
    const detected = c.get("language");
    return withLocale(isLocale(detected) ? detected : FALLBACK_LOCALE, next);
  });
  app.use(async (c, next) => {
    await next();
    if (arrivedOverHttps(c, deps.watcher.config().settings.publicUrl)) c.res.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  });
  const smallBody = bodyLimit({ maxSize: BODY_LIMIT });
  const pdfBody = bodyLimit({ maxSize: PDF_BODY_LIMIT });
  app.use((c, next) => (c.req.path === PDF_UPLOAD_PATH ? pdfBody(c, next) : smallBody(c, next)));
  app.use(csrf());

  app.use(async (c, next) => {
    c.set("assets", assets);
    if (PUBLIC_PATHS.some((pattern) => pattern.test(c.req.path))) return next();
    const state = await access.state();
    const isSetup = state.mode === "setup";
    if (isSetup && !hostAllowed(new URL(c.req.url).hostname, deps.watcher.config().settings.publicUrl)) return c.text(copy.ui.common.hostRefused, 403);
    const signedIn = await session.isOpen(c, state);
    c.set("access", state);
    c.set("signedIn", signedIn);
    if (signedIn || SIGN_IN_PATHS.some((pattern) => pattern.test(c.req.path))) return next();
    const wanted = c.req.method === "GET" ? hereOf(c) : "/";
    return c.redirect(withFrom(isSetup ? "/setup" : "/login", wanted === "/" ? null : wanted), 303);
  });

  app.get("/health", (c) => c.json({ status: "ok" }));
  app.get("/api/status", (c) => {
    const status = statusOf(deps.watcher, deps.version, now());
    return c.json(c.get("signedIn") === true ? status : { ...status, hunts: [] });
  });

  app.get("/manifest.webmanifest", (c) =>
    c.json(
      {
        name: copy.ui.common.appName,
        short_name: copy.ui.common.appName,
        start_url: "/",
        display: "standalone",
        background_color: "#121014",
        theme_color: "#121014",
        icons: [
          { src: "/assets/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/assets/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/assets/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      200,
      { "content-type": "application/manifest+json" },
    ),
  );

  app.use("/assets/*", etag());
  app.get("/sw.js", (c) => serveFile(c, assets, publicDir, "sw.js"));
  app.get("/assets/:folder{(fonts|icons)}/:name", (c) => serveFile(c, assets, join(assetsDir, c.req.param("folder")), c.req.param("name")));
  app.get("/assets/:name", (c) => {
    const name = c.req.param("name");
    return serveFile(c, assets, name === "logo.svg" ? assetsDir : publicDir, name);
  });

  registerAccessRoutes(app, deps, services);
  app.post("/language", async (c) => {
    const form = await c.req.parseBody();
    if (isLocale(form.language)) {
      setCookie(c, LANGUAGE_COOKIE, form.language, {
        httpOnly: true,
        sameSite: "Strict",
        secure: services.isSecure(c),
        path: "/",
        maxAge: LANGUAGE_DAYS * 24 * 60 * 60,
      });
    } else {
      deleteCookie(c, LANGUAGE_COOKIE, { path: "/" });
    }
    return c.redirect("/settings#appearance", 303);
  });

  registerHomeRoutes(app, deps);
  registerDeviceRoutes(app, deps);
  registerHuntsRoutes(app, deps);
  registerHuntZoneRoutes(app, deps);
  registerBrowseRoutes(app, deps);
  registerLogRoutes(app, deps);
  registerSettingsRoutes(app, deps, services);
  registerTicketsRoutes(app, deps);

  app.notFound((c) =>
    renderPage(c, deps, {
      title: copy.ui.common.notFound.title,
      section: "none",
      status: 404,
      body: <Notice tone="muted">{copy.ui.common.notFound.description}</Notice>,
    }),
  );
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    deps.watcher.logger.error("web", { path: c.req.path, error: error.message });
    return renderPage(c, deps, {
      title: copy.ui.common.failure.title,
      section: "none",
      status: 500,
      body: <Notice tone="danger">{copy.ui.common.failure.description}</Notice>,
    });
  });

  return app;
}

async function serveFile(c: Context<AppEnv>, assets: Assets, dir: string, name: string): Promise<Response> {
  if (!ASSET_NAME.test(name)) return c.notFound();
  const extension = name.split(".").pop() ?? "";
  try {
    const body = await readFile(join(dir, name));
    return c.body(new Uint8Array(body), 200, {
      "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream",
      "cache-control": assets.cacheControl(name, c.req.query("v")),
    });
  } catch {
    return c.notFound();
  }
}
