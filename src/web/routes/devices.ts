import type { Context, Hono } from "hono";
import { z } from "zod";
import { cleanName } from "../../destinations.js";
import { subscriptionSchema } from "../../web-push.js";
import type { AppDeps, AppEnv } from "../app.js";

const stateSchema = z.object({ endpoint: z.string() });
const renewalSchema = z.object({ endpoint: z.string(), subscription: subscriptionSchema });
const deviceSchema = z.object({
  name: z
    .string()
    .transform(cleanName)
    .refine((name) => name !== ""),
  subscription: subscriptionSchema,
  previous: z.string().optional(),
});

async function bodyOf<T extends z.ZodType>(c: Context<AppEnv>, schema: T): Promise<z.infer<T> | null> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

export function registerDeviceRoutes(app: Hono<AppEnv>, { watcher }: AppDeps): void {
  app.post("/devices", async (c) => {
    const device = await bodyOf(c, deviceSchema);
    if (device === null) return c.json({ error: "invalid device" }, 400);
    await watcher.devices.add(device);
    return c.json({ ok: true });
  });

  app.post("/devices/state", async (c) => {
    const body = await bodyOf(c, stateSchema);
    if (body === null) return c.json({ error: "invalid device" }, 400);
    return c.json({ ...watcher.devices.state(body.endpoint), key: await watcher.devices.key() });
  });

  app.post("/devices/renew", async (c) => {
    const renewal = await bodyOf(c, renewalSchema);
    if (renewal === null) return c.json({ error: "invalid device" }, 400);
    if (!(await watcher.devices.renew(renewal.endpoint, renewal.subscription))) return c.json({ error: "unknown device" }, 404);
    return c.json({ ok: true });
  });
}
