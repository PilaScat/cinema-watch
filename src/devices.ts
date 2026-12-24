import { deviceAt, deviceDestination, newDeviceId, withSubscription, type Destination, type Device, type DestinationStore } from "./destinations.js";
import type { PushNote } from "./model.js";
import type { Outcome } from "./watcher-rules.js";
import { createPushKey, publicKeyOf, sendPush, subscriptionSecrets, type PushKey, type Subscription } from "./web-push.js";

export interface NewDevice {
  name: string;
  subscription: Subscription;
  previous?: string | undefined;
}

export interface Devices {
  list(): Destination[];
  at(endpoint: string): Destination | null;
  secrets(): string[];
  key(): Promise<string>;
  add(device: NewDevice, isTakingOver: (id: string) => boolean): Promise<string>;
  renew(endpoint: string, subscription: Subscription): Promise<string | null>;
  remove(ids: string[]): Promise<void>;
  send(note: PushNote, ids?: string[]): Promise<Outcome[]>;
}

export function createDevices(options: { destinations: DestinationStore; now: () => number; fetch: typeof fetch }): Devices {
  const { destinations } = options;
  const saved = (): Device[] => destinations.data().devices;

  let creating: Promise<PushKey> | null = null;

  async function createKey(): Promise<PushKey> {
    const pushKey = createPushKey();
    await destinations.save({ pushKey });
    return pushKey;
  }

  function ensureKey(): Promise<PushKey> {
    const { pushKey } = destinations.data();
    if (pushKey !== null) return Promise.resolve(pushKey);
    creating ??= createKey().finally(() => {
      creating = null;
    });
    return creating;
  }

  async function sendTo(device: Device, note: PushNote, key: PushKey): Promise<Outcome> {
    return { id: device.id, pictureError: null, ...(await sendPush(device.subscription, note, { key, now: options.now(), fetch: options.fetch })) };
  }

  return {
    list: () => saved().map(deviceDestination),
    at(endpoint) {
      const device = deviceAt(saved(), endpoint);
      return device === undefined ? null : deviceDestination(device);
    },
    secrets: () => saved().flatMap((device) => subscriptionSecrets(device.subscription)),
    key: async () => publicKeyOf(await ensureKey()),
    async add({ subscription, previous }, isTakingOver) {
      const same = deviceAt(saved(), subscription.endpoint) ?? deviceAt(saved(), previous) ?? saved().find((device) => isTakingOver(device.id));
      const id = same?.id ?? newDeviceId();
      await destinations.save({ devices: withSubscription(saved(), id, subscription) });
      return id;
    },
    async renew(endpoint, subscription) {
      const device = deviceAt(saved(), endpoint);
      if (device === undefined) return null;
      await destinations.save({ devices: withSubscription(saved(), device.id, subscription) });
      return device.id;
    },
    remove: (ids) => destinations.save({ devices: saved().filter((device) => !ids.includes(device.id)) }),
    async send(note, ids) {
      const wanted = saved().filter((device) => ids === undefined || ids.includes(device.id));
      if (wanted.length === 0) return [];
      const key = await ensureKey();
      return Promise.all(wanted.map((device) => sendTo(device, note, key)));
    },
  };
}
