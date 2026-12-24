import type { createApp } from "../../src/web/app.js";
import type { FakeAuthenticator } from "./authenticator.js";

type Instance = Awaited<ReturnType<typeof createApp>>;

export interface Visitor {
  get(path: string): Promise<Response>;
  post(path: string, form?: Record<string, string>): Promise<Response>;
  json(path: string, body: unknown): Promise<Response>;
  cookies: Map<string, string>;
}

export function createVisitor(instance: Instance, origin = "http://localhost"): Visitor {
  const cookies = new Map<string, string>();

  async function send(path: string, init: { method?: string; body?: string | URLSearchParams; type?: string }): Promise<Response> {
    const headers: Record<string, string> = { cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; ") };
    if (init.method === "POST") headers.origin = origin;
    if (init.type !== undefined) headers["content-type"] = init.type;
    const response = await instance.request(`${origin}${path}`, { method: init.method ?? "GET", headers, ...(init.body === undefined ? {} : { body: init.body }) });
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      if (/Max-Age=0/i.test(line)) cookies.delete(pair.slice(0, at));
      else cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }

  return {
    get: (path) => send(path, {}),
    post: (path, form = {}) => send(path, { method: "POST", body: new URLSearchParams(form), type: "application/x-www-form-urlencoded" }),
    json: (path, body) => send(path, { method: "POST", body: JSON.stringify(body), type: "application/json" }),
    cookies,
  };
}

async function challengeOf(response: Response): Promise<string> {
  return ((await response.json()) as { challenge: string }).challenge;
}

export async function addPasskey(visitor: Visitor, authenticator: FakeAuthenticator, origin: string, name = "Telefono"): Promise<Response> {
  const challenge = await challengeOf(await visitor.json("/settings/passkeys/options", {}));
  return visitor.json("/settings/passkeys", { name, response: authenticator.register(challenge, origin) });
}

export async function enterWithPasskey(visitor: Visitor, authenticator: FakeAuthenticator, origin: string): Promise<Response> {
  const challenge = await challengeOf(await visitor.json("/login/passkey/options", {}));
  return visitor.json("/login/passkey", authenticator.login(challenge, origin));
}
