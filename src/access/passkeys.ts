import { createHmac, timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Access, SessionKey } from "./access.js";

const APP_NAME = "cinema-watch";
export const MAX_PASSKEY_NAME = 60;
export const CHALLENGE_MS = 5 * 60_000;
const ALGORITHMS = [-8, -7, -257];

type Purpose = "register" | "login";

interface Asked<T> {
  options: T;
  ticket: string;
}

export interface Passkeys {
  registrationOptions(origin: string): Promise<Asked<PublicKeyCredentialCreationOptionsJSON>>;
  register(origin: string, ticket: string | undefined, name: string, response: RegistrationResponseJSON): Promise<boolean>;
  loginOptions(origin: string): Promise<Asked<PublicKeyCredentialRequestOptionsJSON>>;
  login(ticket: string | undefined, response: AuthenticationResponseJSON): Promise<SessionKey | null>;
}

export function siteOf(origin: string): string {
  return new URL(origin).hostname;
}

export function createPasskeys(options: { access: Access; secret: string; userHandle: Uint8Array<ArrayBuffer>; now: () => number }): Passkeys {
  const { access, secret, userHandle, now } = options;
  const spent = new Map<string, number>();

  function signatureOf(purpose: Purpose, until: string, challenge: string): Buffer {
    return createHmac("sha256", secret).update(["passkey", purpose, until, challenge].join(" ")).digest();
  }

  function ticketFor(purpose: Purpose, challenge: string): string {
    const until = String(now() + CHALLENGE_MS);
    return [until, challenge, signatureOf(purpose, until, challenge).toString("base64url")].join(".");
  }

  function challengeIn(ticket: string | undefined, purpose: Purpose): string | null {
    const [until = "", challenge = "", signature = ""] = ticket?.split(".") ?? [];
    const expected = signatureOf(purpose, until, challenge);
    const given = Buffer.from(signature, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return Number(until) > now() ? challenge : null;
  }

  function spend(challenge: string): boolean {
    const at = now();
    for (const [known, until] of spent) if (until <= at) spent.delete(known);
    if (spent.has(challenge)) return false;
    spent.set(challenge, at + CHALLENGE_MS);
    return true;
  }

  return {
    async registrationOptions(origin) {
      const site = siteOf(origin);
      const { passkeys } = await access.state();
      const created = await generateRegistrationOptions({
        rpName: APP_NAME,
        rpID: site,
        userName: APP_NAME,
        userID: userHandle,
        attestationType: "none",
        supportedAlgorithmIDs: ALGORITHMS,
        excludeCredentials: passkeys.filter((passkey) => siteOf(passkey.origin) === site).map(({ id, transports }) => ({ id, transports })),
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      });
      return { options: created, ticket: ticketFor("register", created.challenge) };
    },
    async register(origin, ticket, name, response) {
      const challenge = challengeIn(ticket, "register");
      if (challenge === null) return false;
      const site = siteOf(origin);
      const { verified, registrationInfo } = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: site,
        requireUserVerification: true,
        supportedAlgorithmIDs: ALGORITHMS,
      });
      if (!verified || !spend(challenge)) return false;
      const { id, publicKey, counter, transports } = registrationInfo.credential;
      await access.addPasskey({
        id,
        publicKey: Buffer.from(publicKey).toString("base64url"),
        counter,
        transports: transports ?? [],
        origin,
        name: name.trim().slice(0, MAX_PASSKEY_NAME) || site,
        createdAt: now(),
        usedAt: null,
      });
      return true;
    },
    async loginOptions(origin) {
      const created = await generateAuthenticationOptions({ rpID: siteOf(origin), userVerification: "required" });
      return { options: created, ticket: ticketFor("login", created.challenge) };
    },
    async login(ticket, response) {
      const challenge = challengeIn(ticket, "login");
      if (challenge === null) return null;
      const passkey = (await access.state()).passkeys.find(({ id }) => id === response.id);
      if (passkey === undefined) return null;
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: passkey.origin,
        expectedRPID: siteOf(passkey.origin),
        credential: { id: passkey.id, publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")), counter: passkey.counter, transports: passkey.transports },
        requireUserVerification: true,
      });
      return verified && spend(challenge) ? access.recordUse(passkey.id, authenticationInfo.newCounter, now()) : null;
    },
  };
}
