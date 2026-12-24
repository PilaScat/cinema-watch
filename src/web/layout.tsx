import type { Child } from "hono/jsx";
import { raw } from "hono/html";
import { Badge, cx, displayClass, Icon } from "./components.js";
import type { IconName } from "./icon-set.js";
import { isNewerVersion } from "./version.js";
import type { Locale } from "../i18n/index.js";
import { copy, currentLocale } from "./i18n.js";

export type Section = "hunts" | "theatres" | "tickets" | "settings" | "none";

export interface PageContext {
  nonce: string;
  version: string;
  latestVersion: string | null;
  signedOut: boolean;
  languageChoice: Locale | "auto";
  assetUrl: (name: string) => string;
}

const THEME_BOOT =
  "(function(){var t='system';try{t=localStorage.getItem('cinema-watch-theme')||'system'}catch(e){}" +
  "var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);" +
  "var c=document.documentElement.classList;c.add('js');c.toggle('dark',d)})();";

const nav: Array<{ section: Exclude<Section, "none">; href: string; icon: IconName }> = [
  { section: "hunts", href: "/", icon: "ticket" },
  { section: "theatres", href: "/theatres", icon: "film" },
  { section: "tickets", href: "/tickets", icon: "qrCode" },
  { section: "settings", href: "/settings", icon: "settings" },
];

export function PageScript(props: { name: string; context: PageContext }) {
  return <script src={props.context.assetUrl(props.name)} defer nonce={props.context.nonce}></script>;
}

export function Layout(props: { title: string; section: Section; context: PageContext; reload?: { after: number; path: string } | null; children: Child }) {
  const ui = copy.ui.common;
  const menu = !props.context.signedOut;
  return (
    <html lang={currentLocale()}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="color-scheme" content="light dark" />
        <title>{`${props.title} · ${ui.appName}`}</title>
        <script nonce={props.context.nonce}>{raw(THEME_BOOT)}</script>
        <link rel="stylesheet" href={props.context.assetUrl("app.css")} />
        <link rel="icon" href="/assets/logo.svg" type="image/svg+xml" />
        <link rel="icon" href="/assets/icons/favicon-32.png" sizes="32x32" type="image/png" />
        <link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#121014" />
        <PageScript name="app.js" context={props.context} />
      </head>
      <body class={cx("min-h-screen antialiased", menu && "pb-(--nav-height) sm:pb-0")} data-reload-after={props.reload?.after} data-reload-path={props.reload?.path}>
        <header class="border-b border-border bg-surface">
          <div class="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
            <a href="/" class="flex items-center gap-2">
              <img src="/assets/logo.svg" alt="" width="32" height="32" class="size-8" />
              <span class={displayClass}>{ui.appName}</span>
            </a>
            {menu ? (
              <nav
                aria-label={ui.nav.label}
                class="fixed inset-x-0 bottom-0 z-30 grid h-(--nav-height) grid-cols-4 border-t border-border bg-surface px-1 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] sm:static sm:flex sm:h-auto sm:gap-1 sm:border-0 sm:p-0"
              >
                {nav.map((item) => (
                  <a
                    href={item.href}
                    aria-current={props.section === item.section ? "page" : undefined}
                    class={cx(
                      "flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-xs font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:flex-row sm:gap-2 sm:px-3 sm:py-2 sm:text-sm",
                      props.section === item.section ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground",
                    )}
                  >
                    <Icon name={item.icon} class="max-sm:size-5" />
                    {ui.nav[item.section]}
                  </a>
                ))}
              </nav>
            ) : null}
          </div>
        </header>
        <main class="mx-auto max-w-6xl px-4 py-6 sm:py-8">{props.children}</main>
        <footer class="mx-auto max-w-6xl px-4 text-xs text-muted">
          <div class="flex flex-wrap items-center gap-2 border-t border-border py-4">
            <span>{ui.version.current(props.context.version)}</span>
            {isNewerVersion(props.context.latestVersion, props.context.version) && props.context.latestVersion ? (
              <a href="https://github.com/PilaScat/cinema-watch/releases" target="_blank" rel="noopener noreferrer">
                <Badge>{ui.version.update(props.context.latestVersion)}</Badge>
              </a>
            ) : null}
            {menu ? (
              <form method="post" action="/logout" class="ml-auto">
                <button type="submit" class="font-semibold hover:text-foreground">
                  {ui.login.logout}
                </button>
              </form>
            ) : null}
          </div>
        </footer>
      </body>
    </html>
  );
}
