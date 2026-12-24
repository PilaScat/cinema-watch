import { huntInterval } from "./config.js";
import { copy } from "./copy.js";
import { addDays, romeInstant, romeNow, romeToday, timeInRange } from "./dates.js";
import type { Config, DeliveryProblem, Hunt, HuntEvent, HuntState, State } from "./model.js";
import type { DigestEntry } from "./notify.js";
import type { HuntObservation } from "./runner.js";
import { huntStateOf } from "./state.js";
import type { IsoDay } from "./types.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const JITTER = 0.1;
export const MANUAL_REFRESH_MS = 30_000;
export const ERROR_WARNING_AFTER_MS = 30 * MINUTE;

export interface Delivery {
  delivered: boolean;
  errors: string[];
  pictureErrors: string[];
}

export function isActive(hunt: Hunt): boolean {
  return hunt.enabled && hunt.archivedAt === null;
}

export function isMuted(huntState: HuntState, at: number): boolean {
  return huntState.mutedUntil !== null && huntState.mutedUntil > at;
}

export function eventAllowed(event: HuntEvent, hunt: Hunt): boolean {
  const flags = hunt.notify;
  switch (event.kind) {
    case "newShowing":
      return flags.newShowings;
    case "seatsFreed":
      return flags.seatsFreed;
    case "lastSeats":
      return flags.lastSeats;
    case "cancelled":
      return flags.cancelled;
    case "moved":
      return flags.moved;
    case "movieAppeared":
      return flags.movieAppeared;
  }
}

export function nextRunAt(hunt: Hunt, settings: Config["settings"], at: number, random: number): number {
  const interval = huntInterval(hunt, settings) * MINUTE;
  return at + Math.round(interval * (1 + random * JITTER));
}

export function isQuiet(settings: Config["settings"], at: number): boolean {
  const hours = settings.quietHours;
  if (hours === null || hours.from === hours.to) return false;
  return timeInRange(romeNow(new Date(at)).time, hours.from, hours.to);
}

function quietEnd(settings: Config["settings"], at: number): number {
  const hours = settings.quietHours;
  if (hours === null || !isQuiet(settings, at)) return at;
  const endOn = (day: IsoDay): number => romeInstant(day, hours.to) + MINUTE;
  const today = romeToday(new Date(at));
  const inRepeatedHour = endOn(today) + HOUR;
  return [endOn(today), inRepeatedHour].find((end) => end > at && !isQuiet(settings, end)) ?? endOn(addDays(today, 1));
}

export function nextRoundAt(hunts: Hunt[], settings: Config["settings"], state: State, at: number): number | null {
  const rounds = hunts.filter(isActive).map((hunt) => quietEnd(settings, Math.max(huntStateOf(state, hunt.id).nextRunAt ?? at, at)));
  return rounds.length === 0 ? null : Math.min(...rounds);
}

export function isDue(hunt: Hunt, state: State, at: number): boolean {
  if (!isActive(hunt)) return false;
  const next = huntStateOf(state, hunt.id).nextRunAt;
  return next === null || next <= at;
}

export function refreshedRecently(huntState: HuntState, at: number): boolean {
  return huntState.manualRunAt !== null && at - huntState.manualRunAt < MANUAL_REFRESH_MS;
}

export function windowEnded(hunt: Hunt, at: number): boolean {
  return hunt.window.kind === "fixed" && hunt.window.to < romeToday(new Date(at));
}

export function finishedHuntIds(config: Config, at: number): string[] {
  return config.hunts.filter((hunt) => isActive(hunt) && windowEnded(hunt, at)).map((hunt) => hunt.id);
}

export function hallsToReconfirm(hunt: Hunt, previous: HuntState, observation: HuntObservation): string[] {
  const changed = observation.hallChanged.map(({ hallKey }) => hallKey).filter((hallKey) => hunt.hallZones[hallKey] !== undefined);
  return [...new Set([...previous.hallsToReconfirm, ...changed])].sort();
}

export interface Outcome {
  id: string;
  error: string | null;
  pictureError: string | null;
  isLost: boolean;
}

type NameOf = (id: string) => string;

export function failuresOf(outcomes: Outcome[], nameOf: NameOf, reasonOf: (outcome: Outcome) => string | null): string[] {
  return outcomes.flatMap((outcome) => {
    const reason = reasonOf(outcome);
    return reason === null ? [] : [copy.errors.source(nameOf(outcome.id), reason)];
  });
}

export function deliveryOf(outcomes: Outcome[], primary: string[], nameOf: NameOf): Delivery {
  return {
    delivered: outcomes.some((outcome) => outcome.error === null && primary.includes(outcome.id)),
    errors: failuresOf(outcomes, nameOf, (outcome) => outcome.error),
    pictureErrors: failuresOf(outcomes, nameOf, (outcome) => outcome.pictureError),
  };
}

export function notReceivingAfter(previous: Record<string, DeliveryProblem>, outcomes: Outcome[], at: number): Record<string, DeliveryProblem> {
  const next = new Map(Object.entries(previous));
  for (const { id, error, isLost } of outcomes) {
    if (error === null) next.delete(id);
    else next.set(id, { since: next.get(id)?.since ?? at, reason: error, isLost });
  }
  return Object.fromEntries(next);
}

export function errorSinceOf(previous: HuntState, failed: boolean, at: number): number | null {
  return failed ? (previous.errorSince ?? at) : null;
}

export function errorWarningDue(huntState: HuntState, errors: string[], at: number, canSend: boolean): boolean {
  if (errors.length === 0 || !canSend || isMuted(huntState, at)) return false;
  if (huntState.errorSince === null || at - huntState.errorSince < ERROR_WARNING_AFTER_MS) return false;
  return huntState.errorNotifiedDay !== romeToday(new Date(at));
}

export function digestEntries(config: Config, state: State, onlyDigest: boolean): DigestEntry[] {
  return config.hunts
    .filter((hunt) => isActive(hunt) && (!onlyDigest || hunt.notify.digest))
    .map((hunt) => {
      const huntState = huntStateOf(state, hunt.id);
      return { hunt, showings: Object.values(huntState.showings), mutedUntil: huntState.mutedUntil };
    });
}

export function digestDue(config: Config, state: State, at: number, canSend: boolean): boolean {
  const digest = config.settings.digest;
  if (!digest.enabled || !canSend) return false;
  const rome = romeNow(new Date(at));
  return rome.time >= digest.time && state.lastDigestDate !== rome.day;
}
