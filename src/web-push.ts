import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, type ECDH } from "node:crypto";
import { z } from "zod";
import { copy } from "./copy.js";
import { redact } from "./log.js";
import type { PushNote } from "./model.js";

const CONTACT = "https://github.com/PilaScat/cinema-watch";
const KEEP_SECONDS = 24 * 60 * 60;
const TOKEN_SECONDS = 12 * 60 * 60;
const TIMEOUT_MS = 30_000;
const LOST = new Set([404, 410]);
const MAX_ENDPOINT = 2_000;
const MAX_ANSWER = 200;

const CURVE = "prime256v1";
const POINT_BYTES = 65;
const AUTH_BYTES = 16;
const SALT_BYTES = 16;
const RECORD_SIZE = 4_096;
const HEADER_BYTES = SALT_BYTES + 5 + POINT_BYTES;
const TAG_BYTES = 16;
const LAST_RECORD = Buffer.from([2]);
export const MAX_PAYLOAD = RECORD_SIZE - HEADER_BYTES - TAG_BYTES - LAST_RECORD.length;

const SERVICES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(fcm\.googleapis|jmt17\.google)\.com$/, "Google"],
  [/^updates\.push\.services\.mozilla\.com$/, "Mozilla"],
  [/^web\.push\.apple\.com$/, "Apple"],
  [/^([a-z0-9-]+\.)+notify\.windows\.com$/, "Microsoft"],
];

export function pushServiceOf(endpoint: string): string | null {
  if (!URL.canParse(endpoint)) return null;
  const { protocol, hostname, port, username } = new URL(endpoint);
  if (protocol !== "https:" || port !== "" || username !== "") return null;
  return SERVICES.find(([host]) => host.test(hostname))?.[1] ?? null;
}

function bytesOf(text: string): Buffer {
  return Buffer.from(text, "base64url");
}

const bytes = (length: number) => z.string().refine((text) => /^[\w-]+$/.test(text) && bytesOf(text).length === length);

export const subscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(MAX_ENDPOINT)
    .refine((endpoint) => pushServiceOf(endpoint) !== null),
  keys: z.object({ p256dh: bytes(POINT_BYTES), auth: bytes(AUTH_BYTES) }),
});
export type Subscription = z.infer<typeof subscriptionSchema>;

export const pushKeySchema = z.object({ kty: z.literal("EC"), crv: z.literal("P-256"), x: z.string(), y: z.string(), d: z.string() });
export type PushKey = z.infer<typeof pushKeySchema>;

export function createPushKey(): PushKey {
  return pushKeySchema.parse(generateKeyPairSync("ec", { namedCurve: CURVE }).privateKey.export({ format: "jwk" }));
}

export function publicKeyOf({ x, y }: PushKey): string {
  return Buffer.concat([Buffer.from([4]), bytesOf(x), bytesOf(y)]).toString("base64url");
}

export function subscriptionSecrets({ endpoint, keys }: Subscription): string[] {
  return [endpoint, ...new URL(endpoint).pathname.split("/").slice(-1), keys.p256dh, keys.auth].filter((secret) => secret !== "");
}

function derive(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, salt, info, length));
}

function newSender(): { ecdh: ECDH; salt: Buffer } {
  const ecdh = createECDH(CURVE);
  ecdh.generateKeys();
  return { ecdh, salt: randomBytes(SALT_BYTES) };
}

export function encrypt(text: string, { p256dh, auth }: Subscription["keys"], { ecdh, salt } = newSender()): Buffer<ArrayBuffer> {
  const receiver = bytesOf(p256dh);
  const sender = ecdh.getPublicKey();
  const secret = derive(ecdh.computeSecret(receiver), bytesOf(auth), Buffer.concat([Buffer.from("WebPush: info\0"), receiver, sender]), 32);
  const key = derive(secret, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derive(secret, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([salt, recordSize, Buffer.from([sender.length]), sender, cipher.update(text), cipher.update(LAST_RECORD), cipher.final(), cipher.getAuthTag()]);
}

export function payloadOf({ title, body, path }: PushNote): string {
  const lines = body.split("\n");
  let payload = JSON.stringify({ title, body, path });
  while (lines.length > 0 && Buffer.byteLength(payload) > MAX_PAYLOAD) {
    lines.pop();
    payload = JSON.stringify({ title, body: [...lines, "…"].join("\n"), path });
  }
  return payload;
}

function authorizationOf(audience: string, key: PushKey, now: number): string {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: audience, exp: Math.floor(now / 1000) + TOKEN_SECONDS, sub: CONTACT })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key: createPrivateKey({ key, format: "jwk" }), dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${unsigned}.${signature}, k=${publicKeyOf(key)}`;
}

export interface PushOutcome {
  error: string | null;
  isLost: boolean;
}

export async function sendPush(subscription: Subscription, note: PushNote, options: { key: PushKey; now: number; fetch: typeof fetch }): Promise<PushOutcome> {
  const { endpoint, keys } = subscription;
  try {
    const response = await options.fetch(endpoint, {
      method: "POST",
      body: encrypt(payloadOf(note), keys),
      headers: {
        authorization: authorizationOf(new URL(endpoint).origin, options.key, options.now),
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: String(KEEP_SECONDS),
        urgency: "high",
      },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = (await response.text()).replace(/\s+/g, " ").trim().slice(0, MAX_ANSWER);
    if (response.ok) return { error: null, isLost: false };
    if (LOST.has(response.status)) return { error: copy.errors.deviceLost, isLost: true };
    const reason = [copy.errors.reasons.status(response.status), answer].filter((part) => part !== "").join(": ");
    return { error: redact(reason, subscriptionSecrets(subscription)), isLost: false };
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    return { error: isTimeout ? copy.errors.sendTimeout : copy.errors.reasons.network, isLost: false };
  }
}
