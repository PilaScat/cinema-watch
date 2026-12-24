import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readFile, writeFile, chmod } from "node:fs/promises";
import { isIP } from "node:net";
import { join } from "node:path";
import type { FixedPassword } from "../access/access.js";

const LOCK_ATTEMPTS = 5;
const LOCK_MS = 15 * 60_000;
const COMPARE_SALT = randomBytes(16);
const COMPARE_LENGTH = 32;
const SESSION_KEY_LENGTH = 32;
const TAG_LENGTH = 32;
const MAX_TRACKED = 1000;

export async function loadSecret(dataDir: string): Promise<string> {
  const file = join(dataDir, "secret");
  try {
    const existing = (await readFile(file, "utf8")).trim();
    if (existing.length >= 32) return existing;
  } catch {
    return createSecret(file);
  }
  return createSecret(file);
}

async function createSecret(file: string): Promise<string> {
  const secret = randomBytes(32).toString("hex");
  await writeFile(file, secret, { mode: 0o600 });
  await chmod(file, 0o600).catch(() => undefined);
  return secret;
}

function stretched(password: string, salt: Buffer | string, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, length, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function fixedPasswordOf(value: string | undefined, secret: string): Promise<FixedPassword | null> {
  const password = value?.trim() ?? "";
  if (password === "") return null;
  const [sessionKey, target] = await Promise.all([stretched(password, secret, SESSION_KEY_LENGTH), stretched(password, COMPARE_SALT, COMPARE_LENGTH)]);
  return { sessionKey, matches: async (given) => timingSafeEqual(await stretched(given, COMPARE_SALT, COMPARE_LENGTH), target) };
}

export function userHandleOf(secret: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHmac("sha256", secret).update("passkey user").digest());
}

function sessionTag(secret: string, sessionKey: Buffer): string {
  return createHmac("sha256", secret).update(sessionKey).digest("hex").slice(0, TAG_LENGTH);
}

export function sessionValue(secret: string, sessionKey: Buffer, expiresAt: number): string {
  return `${expiresAt}.${sessionTag(secret, sessionKey)}`;
}

export function sessionValid(value: string | false | undefined, secret: string, sessionKey: Buffer, at: number): boolean {
  if (typeof value !== "string") return false;
  const [expires, tag, ...rest] = value.split(".");
  if (expires === undefined || tag === undefined || rest.length > 0 || !/^\d+$/.test(expires)) return false;
  const expected = Buffer.from(sessionTag(secret, sessionKey));
  const given = Buffer.from(tag);
  return Number(expires) > at && given.length === expected.length && timingSafeEqual(given, expected);
}

const PRIVATE_SUFFIXES = [".local", ".lan", ".internal", ".home.arpa", ".localhost"];

export function hostAllowed(hostname: string, publicUrl: string | null): boolean {
  const host = hostname.toLowerCase();
  if (host.startsWith("[") || isIP(host) !== 0) return true;
  if (!host.includes(".") || PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  return publicUrl !== null && new URL(publicUrl).hostname.toLowerCase() === host;
}

export interface Lockout {
  tryOnce(ip: string): boolean;
  succeed(ip: string): void;
  tracked(): number;
}

export function createLockout(now: () => number): Lockout {
  const attempts = new Map<string, { count: number; lastAt: number }>();
  function forget(at: number): void {
    for (const [ip, { lastAt }] of attempts) {
      if (at - lastAt >= LOCK_MS || at < lastAt) attempts.delete(ip);
    }
    for (const ip of attempts.keys()) {
      if (attempts.size < MAX_TRACKED) break;
      attempts.delete(ip);
    }
  }
  return {
    tryOnce(ip) {
      const at = now();
      forget(at);
      const count = attempts.get(ip)?.count ?? 0;
      if (count >= LOCK_ATTEMPTS) return false;
      attempts.delete(ip);
      attempts.set(ip, { count: count + 1, lastAt: at });
      return true;
    },
    succeed(ip) {
      attempts.delete(ip);
    },
    tracked: () => attempts.size,
  };
}
