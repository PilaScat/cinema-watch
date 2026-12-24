import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import type { Access, AccessState, SessionKey } from "../access/access.js";
import type { Passkeys } from "../access/passkeys.js";
import type { AppEnv } from "./app.js";
import { sessionValid, sessionValue, type Lockout } from "./auth.js";

const SESSION_COOKIE = "cw_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60;

export interface Session {
  isOpen(c: Context<AppEnv>, state: AccessState): Promise<boolean>;
  open(c: Context<AppEnv>, sessionKey: SessionKey): Promise<void>;
  close(c: Context<AppEnv>): void;
}

export interface AccessServices {
  access: Access;
  passkeys: Passkeys;
  lockout: Lockout;
  session: Session;
  addressOf: (c: Context<AppEnv>) => string;
  attemptOf: (c: Context<AppEnv>) => string;
  isSecure: (c: Context<AppEnv>) => boolean;
}

export function createSession(options: { secret: string; now: () => number; isSecure: (c: Context<AppEnv>) => boolean }): Session {
  const { secret, now, isSecure } = options;
  return {
    async isOpen(c, state) {
      if (state.mode === "setup") return false;
      return sessionValid(await getSignedCookie(c, secret, SESSION_COOKIE), secret, state.sessionKey, now());
    },
    async open(c, sessionKey) {
      await setSignedCookie(c, SESSION_COOKIE, sessionValue(secret, sessionKey, now() + SESSION_SECONDS * 1000), secret, {
        httpOnly: true,
        sameSite: "Lax",
        secure: isSecure(c),
        path: "/",
        maxAge: SESSION_SECONDS,
      });
    },
    close(c) {
      deleteCookie(c, SESSION_COOKIE, { path: "/" });
    },
  };
}
