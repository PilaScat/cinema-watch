import { createHash } from "node:crypto";

const ADDRESS = /^[a-z0-9]{1,32}:\/\/[^\s\p{Cc}]+$/iu;
const ADDRESS_START = /(?<![a-z0-9])[a-z0-9]{1,32}:\/\//gi;
const SEPARATOR = /[\s,;]/;
const SEGMENTS = /[/?&;]/;
const PIECES = /[/?&;=@:,#]/;
const MIN_SECRET_LENGTH = 4;
const TELEGRAM = "tgram";
const TAIL_LENGTH = 4;
const ID_LENGTH = 12;

const FILE_PARAMETERS = new Set(["template", "keyfile", "subfile", "pgppub", "pgpprv"]);
const DEFAULTS = { overflow: "split", cto: "10", rto: "30", retry: "2", wait: "10" };
const TELEGRAM_DEFAULTS = { ...DEFAULTS, album: "yes" };

export type AddressProblem = "format" | "readsFile";

function withoutOuterSeparators(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && SEPARATOR.test(text.charAt(start))) start += 1;
  while (end > start && SEPARATOR.test(text.charAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

export function splitAddresses(text: string): string[] {
  const starts = [...text.matchAll(ADDRESS_START)]
    .map((match) => match.index)
    .filter((index) => index === 0 || SEPARATOR.test(text.charAt(index - 1)));
  return [0, ...starts]
    .map((start, position) => withoutOuterSeparators(text.slice(start, starts[position])))
    .filter((address) => address !== "");
}

export function schemeOf(address: string): string {
  return address.slice(0, Math.max(0, address.indexOf("://"))).toLowerCase();
}

export function isTelegram(address: string): boolean {
  return schemeOf(address) === TELEGRAM;
}

export function serviceOf(address: string): string {
  return isTelegram(address) ? "Telegram" : schemeOf(address);
}

export function labelOf(address: string): string {
  const target = (address.slice(address.indexOf("://") + 3).split("?")[0] ?? "").replace(/\/$/, "");
  return `${serviceOf(address)} …${target.slice(-Math.min(TAIL_LENGTH, Math.ceil(target.length / 2)))}`;
}

export function addressId(address: string): string {
  return createHash("sha256").update(address).digest("hex").slice(0, ID_LENGTH);
}

export function telegramAddress(token: string, chatId: string): string {
  return `${TELEGRAM}://${token}/${chatId}`;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function parameterNames(address: string): Set<string> {
  const start = address.indexOf("?");
  if (start === -1) return new Set();
  const pairs = address.slice(start + 1).split(/[&;]/);
  return new Set(pairs.map((pair) => decoded(pair.split("=", 1)[0] ?? "").toLowerCase().replace(/[^a-z]/g, "")));
}

export function addressProblem(address: string): AddressProblem | null {
  if (!ADDRESS.test(address) || splitAddresses(address).length !== 1) return "format";
  return [...parameterNames(address)].some((name) => FILE_PARAMETERS.has(name)) ? "readsFile" : null;
}

export function withDefaults(address: string): string {
  const written = parameterNames(address);
  const added = Object.entries(isTelegram(address) ? TELEGRAM_DEFAULTS : DEFAULTS).filter(([name]) => !written.has(name));
  const forced = isTelegram(address) ? [["detect", "no"]] : [];
  const parameters = [...added, ...forced].map(([name, value]) => `${name}=${value}`);
  if (parameters.length === 0) return address;
  return `${address}${address.includes("?") ? "&" : "?"}${parameters.join("&")}`;
}

export function secretsOf(address: string, minLength = MIN_SECRET_LENGTH): string[] {
  const rest = address.slice(address.indexOf("://") + 3);
  const written = [address, rest, ...rest.split(SEGMENTS), ...rest.split(PIECES)];
  const variants = written.flatMap((piece) => [piece, decoded(piece), encodeURIComponent(decoded(piece))]);
  const secrets = new Set(variants.flatMap((piece) => [piece, piece.toLowerCase()]).filter((piece) => piece.length >= minLength));
  return [...secrets].sort((a, b) => b.length - a.length);
}
