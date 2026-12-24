import { randomBytes } from "node:crypto";
import { access as reach } from "node:fs/promises";
import { z } from "zod";
import { StoreError, type createStore } from "../store.js";
import { hashPassword, MAX_PASSWORD, MIN_PASSWORD, passwordMatches } from "./passwords.js";

const ACCESS_FILE = "access.json";
const GENERATION_BYTES = 32;
const NEW_PASSWORD_BYTES = 12;
const MAX_RESET_WRITES = 5;
const STORED_HASH = /^[\w-]+\.[\w-]+$/;

type Store = ReturnType<typeof createStore>;

const passkeySchema = z.object({
  id: z.string().min(1),
  publicKey: z.string().min(1),
  counter: z.number(),
  transports: z.array(z.string()),
  origin: z.url(),
  name: z.string(),
  createdAt: z.number(),
  usedAt: z.number().nullable(),
});

const accessSchema = z.object({
  password: z.string().regex(STORED_HASH).nullable().catch(null),
  generation: z.string(),
  passkeys: z.array(passkeySchema),
});

export type Passkey = z.infer<typeof passkeySchema>;
type AccessData = z.infer<typeof accessSchema>;
type AccessFile = { status: "missing" } | { status: "broken" } | { status: "ready"; data: AccessData };

export type AccessMode = "setup" | "password" | "variable" | "recovery";

export type SessionKey = Buffer;

export interface AccessState {
  mode: AccessMode;
  passkeys: Passkey[];
  sessionKey: SessionKey;
}

export type AccessErrorCode = "length" | "exists" | "fixed" | "broken" | "gone";

export class AccessError extends Error {
  override readonly name = "AccessError";

  constructor(readonly code: AccessErrorCode) {
    super(`Access refused: ${code}`);
  }
}

export interface FixedPassword {
  sessionKey: SessionKey;
  matches(given: string): Promise<boolean>;
}

export interface Access {
  state(): Promise<AccessState>;
  create(password: string): Promise<SessionKey>;
  unlock(password: string): Promise<SessionKey | null>;
  change(password: string): Promise<SessionKey>;
  addPasskey(passkey: Passkey): Promise<SessionKey>;
  recordUse(id: string, counter: number, usedAt: number): Promise<SessionKey>;
  removePasskey(id: string): Promise<SessionKey>;
}

function newGeneration(): string {
  return randomBytes(GENERATION_BYTES).toString("base64url");
}

function requireLength(password: string): void {
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw new AccessError("length");
}

async function exists(path: string): Promise<boolean> {
  try {
    await reach(path);
    return true;
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ENOENT");
  }
}

async function readAccess(store: Store): Promise<AccessFile> {
  if (!(await exists(store.path(ACCESS_FILE)))) return { status: "missing" };
  try {
    const parsed = accessSchema.safeParse(await store.readJson(ACCESS_FILE));
    return parsed.success ? { status: "ready", data: parsed.data } : { status: "broken" };
  } catch (error) {
    if (error instanceof StoreError) return { status: "broken" };
    throw error;
  }
}

function writeAccess(store: Store, data: AccessData): Promise<void> {
  return store.writeJson(ACCESS_FILE, data, { private: true });
}

function modeOf(file: AccessFile, fixed: FixedPassword | null): AccessMode {
  if (fixed !== null) return "variable";
  if (file.status === "missing") return "setup";
  return file.status === "ready" && file.data.password !== null ? "password" : "recovery";
}

function sessionKeyOf(file: AccessFile, fixed: FixedPassword | null): SessionKey {
  if (file.status !== "ready") return Buffer.concat([fixed?.sessionKey ?? Buffer.alloc(0), Buffer.from(file.status === "broken" ? file.status : "")]);
  const own = fixed?.sessionKey ?? Buffer.from(file.data.password ?? "");
  return Buffer.concat([own, Buffer.from(file.data.generation)]);
}

export function createAccess(store: Store, fixed: FixedPassword | null): Access {
  let queue: Promise<unknown> = Promise.resolve();

  function update(change: (data: AccessData | null) => AccessData): Promise<SessionKey> {
    const run = queue.then(async () => {
      const file = await readAccess(store);
      if (file.status === "broken") throw new AccessError("broken");
      const data = change(file.status === "ready" ? file.data : null);
      await writeAccess(store, data);
      return sessionKeyOf({ status: "ready", data }, fixed);
    });
    queue = run.catch(() => undefined);
    return run;
  }

  function changePasskey(id: string, change: (passkey: Passkey) => Passkey[], generation?: string): Promise<SessionKey> {
    return update((data) => {
      if (data?.passkeys.some((passkey) => passkey.id === id) !== true) throw new AccessError("gone");
      return { ...data, generation: generation ?? data.generation, passkeys: data.passkeys.flatMap((passkey) => (passkey.id === id ? change(passkey) : [passkey])) };
    });
  }

  return {
    async state() {
      const file = await readAccess(store);
      return { mode: modeOf(file, fixed), passkeys: file.status === "ready" ? file.data.passkeys : [], sessionKey: sessionKeyOf(file, fixed) };
    },
    async create(password) {
      if (fixed !== null) throw new AccessError("fixed");
      requireLength(password);
      const hash = await hashPassword(password);
      return update((data) => {
        if (data !== null) throw new AccessError("exists");
        return { password: hash, generation: newGeneration(), passkeys: [] };
      });
    },
    async unlock(password) {
      if (password.length > MAX_PASSWORD) return null;
      const file = await readAccess(store);
      const stored = file.status === "ready" ? file.data.password : null;
      const isRight = fixed === null ? stored !== null && (await passwordMatches(password, stored)) : await fixed.matches(password);
      return isRight ? sessionKeyOf(file, fixed) : null;
    },
    async change(password) {
      if (fixed !== null) throw new AccessError("fixed");
      requireLength(password);
      const hash = await hashPassword(password);
      return update((data) => {
        if (data === null) throw new AccessError("gone");
        return { ...data, password: hash, generation: newGeneration() };
      });
    },
    addPasskey: (passkey) =>
      update((data) => {
        const { password, generation, passkeys } = data ?? { password: null, generation: "", passkeys: [] };
        return { password, generation, passkeys: [...passkeys.filter(({ id }) => id !== passkey.id), passkey] };
      }),
    recordUse: (id, counter, usedAt) => changePasskey(id, (passkey) => [{ ...passkey, counter, usedAt }]),
    removePasskey: (id) => changePasskey(id, () => [], newGeneration()),
  };
}

export interface ResetResult {
  password: string | null;
  removedPasskeys: number;
}

export async function resetAccess(store: Store, options: { hasFixedPassword: boolean; settle: () => Promise<void> }): Promise<ResetResult> {
  const before = await readAccess(store);
  const password = options.hasFixedPassword ? null : randomBytes(NEW_PASSWORD_BYTES).toString("base64url");
  const data: AccessData = { password: password === null ? null : await hashPassword(password), generation: newGeneration(), passkeys: [] };
  for (let write = 0; write < MAX_RESET_WRITES; write += 1) {
    await writeAccess(store, data);
    await options.settle();
    const after = await readAccess(store);
    if (after.status === "ready" && JSON.stringify(after.data) === JSON.stringify(data)) {
      return { password, removedPasskeys: before.status === "ready" ? before.data.passkeys.length : 0 };
    }
  }
  throw new AccessError("broken");
}
