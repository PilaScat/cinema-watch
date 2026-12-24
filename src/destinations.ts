import { z } from "zod";
import { addressId, labelOf, serviceOf } from "./apprise-address.js";
import type { DeliveryProblem } from "./model.js";
import { StoreError, type createStore } from "./store.js";

const DESTINATIONS_FILE = "destinations.json";
export const MAX_DESTINATION_NAME = 40;

type Store = ReturnType<typeof createStore>;
export type SavedNames = Record<string, string>;

const fileSchema = z.object({ names: z.record(z.string(), z.string().min(1)) });

export interface DestinationNaming {
  chosen: SavedNames;
  added: { name: string; addresses: string[] };
}

export interface DestinationView {
  id: string;
  name: string;
  detail: string;
  problem: DeliveryProblem | null;
}

export const NO_NAMING: DestinationNaming = { chosen: {}, added: { name: "", addresses: [] } };

export function cleanName(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, MAX_DESTINATION_NAME).trim();
}

function freeName(wanted: string, taken: Set<string>): string {
  if (!taken.has(wanted)) return wanted;
  let number = 2;
  while (taken.has(`${wanted} ${number}`)) number += 1;
  return `${wanted} ${number}`;
}

export function destinationNames(addresses: string[], saved: SavedNames): Map<string, string> {
  const ids = new Map(addresses.map((address) => [addressId(address), address]));
  const taken = new Set([...ids.keys()].flatMap((id) => saved[id] ?? []));
  return new Map(
    [...ids].map(([id, address]) => {
      const name = saved[id] ?? freeName(serviceOf(address), taken);
      taken.add(name);
      return [id, name];
    }),
  );
}

export function viewsOf(addresses: string[], names: Map<string, string>, notReceiving: Record<string, DeliveryProblem>): DestinationView[] {
  return addresses.map((address) => {
    const id = addressId(address);
    return { id, name: names.get(id) ?? serviceOf(address), detail: labelOf(address), problem: notReceiving[id] ?? null };
  });
}

export function renamedDestinations(addresses: string[], saved: SavedNames, naming: DestinationNaming, seen = destinationNames(addresses, saved)): SavedNames {
  const shown = destinationNames(addresses, Object.fromEntries(seen));
  const next = Object.fromEntries(Object.entries(saved).filter(([id]) => shown.has(id)));
  const written = [...Object.entries(naming.chosen), ...naming.added.addresses.map((address): [string, string] => [addressId(address), naming.added.name])];
  const changed = new Map(written.map(([id, text]): [string, string] => [id, cleanName(text)]).filter(([id, name]) => name !== "" && shown.has(id) && shown.get(id) !== name));
  for (const id of changed.keys()) shown.delete(id);
  for (const [id, wanted] of changed) {
    const name = freeName(wanted, new Set(shown.values()));
    next[id] = name;
    shown.set(id, name);
  }
  const shifted = destinationNames(addresses, next);
  return { ...next, ...Object.fromEntries([...shown].filter(([id, name]) => shifted.get(id) !== name)) };
}

export interface DestinationStore {
  names(): SavedNames;
  save(names: SavedNames): Promise<void>;
}

async function readNames(store: Store, now: () => number): Promise<SavedNames> {
  try {
    const raw = await store.readJson(DESTINATIONS_FILE);
    if (raw === null) return {};
    const parsed = fileSchema.safeParse(raw);
    if (parsed.success) return parsed.data.names;
  } catch (error) {
    if (!(error instanceof StoreError) || error.kind !== "corrupt") throw error;
  }
  await store.backup(DESTINATIONS_FILE, String(now()));
  return {};
}

export async function createDestinationStore(store: Store, now: () => number): Promise<DestinationStore> {
  let names = await readNames(store, now);
  return {
    names: () => names,
    async save(next) {
      if (JSON.stringify(next) === JSON.stringify(names)) return;
      await store.writeJson(DESTINATIONS_FILE, { names: next }, { private: true });
      names = next;
    },
  };
}
