import { setTimeout as pause } from "node:timers/promises";
import { resetAccess } from "./access/access.js";
import { deviceNamesIn } from "./destinations.js";
import { createStore } from "./store.js";

const SETTLE_MS = 1_000;

const DEFAULT_PUID = 99;
const DEFAULT_PGID = 100;

function idOf(value: string | undefined, fallback: number): number {
  return value === undefined || value === "" ? fallback : Number(value);
}

function becomeUserOfTheApp(): void {
  if (process.getuid?.() !== 0) return;
  const gid = idOf(process.env.PGID, DEFAULT_PGID);
  process.setgroups?.([gid]);
  process.setgid?.(gid);
  process.setuid?.(idOf(process.env.PUID, DEFAULT_PUID));
}

const dataDir = process.env.DATA_DIR ?? "/data";
becomeUserOfTheApp();
const hasFixedPassword = (process.env.UI_PASSWORD?.trim() ?? "") !== "";
const store = createStore(dataDir);
const { password, removedPasskeys } = await resetAccess(store, { hasFixedPassword, settle: () => pause(SETTLE_MS) });
process.stdout.write(password === null ? "The password comes from UI_PASSWORD: change it in the container settings\n" : `New password: ${password}\n`);
process.stdout.write(`Passkeys removed: ${removedPasskeys}. Every device has to sign in again.\n`);
const devices = await deviceNamesIn(store);
if (devices.length > 0) process.stdout.write(`Devices that receive the alerts, to check in Settings: ${devices.join(", ")}\n`);
