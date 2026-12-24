import { randomBytes } from "node:crypto";
import { z } from "zod";
import { addressId, labelOf, serviceOf } from "./apprise-address.js";
import type { DeliveryProblem } from "./model.js";
import { StoreError, type createStore } from "./store.js";
import { pushKeySchema, pushServiceOf, subscriptionSchema, type Subscription } from "./web-push.js";

const DESTINATIONS_FILE = "destinations.json";
const DEVICE_ID_BYTES = 6;
export const MAX_DESTINATION_NAME = 40;

type Store = ReturnType<typeof createStore>;
export type SavedNames = Record<string, string>;

const deviceSchema = z.object({ id: z.string().min(1), subscription: subscriptionSchema });
const fileSchema = z.object({
  names: z.record(z.string(), z.string().min(1)).default({}),
  devices: z.array(deviceSchema).default([]),
  pushKey: pushKeySchema.nullable().default(null),
});

export type Device = z.infer<typeof deviceSchema>;
export type DestinationData = z.infer<typeof fileSchema>;

export interface Destination {
  id: string;
  service: string;
  detail: string;
  isDevice: boolean;
}

export interface DestinationView extends Destination {
  name: string;
  problem: DeliveryProblem | null;
}

export interface DestinationEdits {
  names: SavedNames;
  added: { name: string; addresses: string[] };
  removed: string[];
}

export const NO_EDITS: DestinationEdits = { names: {}, added: { name: "", addresses: [] }, removed: [] };

export function addressDestination(address: string): Destination {
  return { id: addressId(address), service: serviceOf(address), detail: labelOf(address), isDevice: false };
}

export function deviceDestination({ id, subscription }: Device): Destination {
  const service = pushServiceOf(subscription.endpoint) ?? "";
  return { id, service, detail: service, isDevice: true };
}

export function cleanName(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, MAX_DESTINATION_NAME).trim();
}

function freeName(wanted: string, taken: Set<string>): string {
  if (!taken.has(wanted)) return wanted;
  let number = 2;
  while (taken.has(`${wanted} ${number}`)) number += 1;
  return `${wanted} ${number}`;
}

export function destinationNames(destinations: Destination[], saved: SavedNames): Map<string, string> {
  const services = new Map(destinations.map(({ id, service }) => [id, service]));
  const taken = new Set([...services.keys()].flatMap((id) => saved[id] ?? []));
  return new Map(
    [...services].map(([id, service]) => {
      const name = saved[id] ?? freeName(service, taken);
      taken.add(name);
      return [id, name];
    }),
  );
}

export function viewsOf(destinations: Destination[], names: Map<string, string>, notReceiving: Record<string, DeliveryProblem>): DestinationView[] {
  return destinations.map((destination) => ({ ...destination, name: names.get(destination.id) ?? destination.service, problem: notReceiving[destination.id] ?? null }));
}

export function renamedDestinations(destinations: Destination[], saved: SavedNames, edits: DestinationEdits, seen = destinationNames(destinations, saved)): SavedNames {
  const shown = destinationNames(destinations, Object.fromEntries(seen));
  const next = Object.fromEntries(Object.entries(saved).filter(([id]) => shown.has(id)));
  const written = [...Object.entries(edits.names), ...edits.added.addresses.map((address): [string, string] => [addressId(address), edits.added.name])];
  const changed = new Map(written.map(([id, text]): [string, string] => [id, cleanName(text)]).filter(([id, name]) => name !== "" && shown.has(id) && shown.get(id) !== name));
  for (const id of changed.keys()) shown.delete(id);
  for (const [id, wanted] of changed) {
    const name = freeName(wanted, new Set(shown.values()));
    next[id] = name;
    shown.set(id, name);
  }
  const shifted = destinationNames(destinations, next);
  return { ...next, ...Object.fromEntries([...shown].filter(([id, name]) => shifted.get(id) !== name)) };
}

export function newDeviceId(): string {
  return randomBytes(DEVICE_ID_BYTES).toString("hex");
}

export function deviceAt(devices: Device[], endpoint: string | undefined): Device | undefined {
  return devices.find((device) => device.subscription.endpoint === endpoint);
}

export function withSubscription(devices: Device[], id: string, subscription: Subscription): Device[] {
  const others = devices.filter((device) => device.id === id || device.subscription.endpoint !== subscription.endpoint);
  if (!others.some((device) => device.id === id)) return [...others, { id, subscription }];
  return others.map((device) => (device.id === id ? { id, subscription } : device));
}

export interface DestinationStore {
  readonly unreadableCopy: string | null;
  data(): DestinationData;
  save(change: Partial<DestinationData>): Promise<void>;
}

async function readData(store: Store, now: () => number): Promise<{ data: DestinationData; unreadableCopy: string | null }> {
  try {
    const parsed = fileSchema.safeParse((await store.readJson(DESTINATIONS_FILE)) ?? {});
    if (parsed.success) return { data: parsed.data, unreadableCopy: null };
  } catch (error) {
    if (!(error instanceof StoreError) || error.kind !== "corrupt") throw error;
  }
  return { data: fileSchema.parse({}), unreadableCopy: await store.backup(DESTINATIONS_FILE, String(now())) };
}

export async function createDestinationStore(store: Store, now: () => number): Promise<DestinationStore> {
  const { data: saved, unreadableCopy } = await readData(store, now);
  let data = saved;
  let writing: Promise<unknown> = Promise.resolve();

  async function write(change: Partial<DestinationData>): Promise<void> {
    const next = { ...data, ...change };
    if (JSON.stringify(next) === JSON.stringify(data)) return;
    await store.writeJson(DESTINATIONS_FILE, next, { private: true });
    data = next;
  }

  return {
    unreadableCopy,
    data: () => data,
    save(change) {
      const written = writing.then(() => write(change));
      writing = written.catch(() => undefined);
      return written;
    },
  };
}

export async function deviceNamesIn(store: Store): Promise<string[]> {
  const parsed = fileSchema.safeParse(await store.readJson(DESTINATIONS_FILE).catch(() => null));
  if (!parsed.success) return [];
  const { devices, names } = parsed.data;
  return devices.map((device) => names[device.id] ?? deviceDestination(device).service);
}
