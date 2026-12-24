import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const FINGERPRINTED = /^[A-Za-z0-9-]+\.(css|js)$/;
const FINGERPRINT_LENGTH = 12;
const FOREVER = "public, max-age=31536000, immutable";
const ONE_HOUR = "public, max-age=3600";
const ASK_EVERY_TIME = "no-cache";

export interface Assets {
  url(name: string): string;
  cacheControl(name: string, version: string | undefined): string;
}

async function fingerprintsOf(folder: string): Promise<Map<string, string>> {
  const names = (await readdir(folder)).filter((name) => FINGERPRINTED.test(name));
  const entries = await Promise.all(
    names.map(async (name): Promise<[string, string]> => {
      const hash = createHash("sha256").update(await readFile(join(folder, name)));
      return [name, hash.digest("hex").slice(0, FINGERPRINT_LENGTH)];
    }),
  );
  return new Map(entries);
}

export async function createAssets(folder: string): Promise<Assets> {
  const fingerprints = await fingerprintsOf(folder);
  return {
    url(name) {
      const fingerprint = fingerprints.get(name);
      return fingerprint === undefined ? `/assets/${name}` : `/assets/${name}?v=${fingerprint}`;
    },
    cacheControl(name, version) {
      if (!FINGERPRINTED.test(name)) return ONE_HOUR;
      return version !== undefined && version === fingerprints.get(name) ? FOREVER : ASK_EVERY_TIME;
    },
  };
}
