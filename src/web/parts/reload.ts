import type { Hunt } from "../../model.js";
import { nextRoundAt } from "../../watcher-rules.js";
import type { Watcher } from "../../watcher.js";

const AFTER_ROUND_MS = 45_000;
const MIN_RELOAD_MS = 60_000;

export function reloadDelay(watcher: Watcher, hunts: Hunt[], now: number): number | null {
  const next = nextRoundAt(hunts, watcher.config().settings, watcher.state(), now);
  return next === null ? null : Math.max(next - now + AFTER_ROUND_MS, MIN_RELOAD_MS);
}
