import type { HallView } from "../../watcher.js";
import { copy, formatEur, formatTier } from "../i18n.js";

function amount(price: number, varies: boolean): string {
  return varies ? copy.ui.performance.priceFrom(formatEur(price)) : formatEur(price);
}

export function lowestPrice(view: HallView): string | null {
  const { priceFrom } = view.performance;
  return priceFrom === null ? null : amount(priceFrom, new Set(view.tiers.map((tier) => tier.price)).size > 1);
}

export function fullPrices(view: HallView): string[] {
  if (view.tiers.length > 1) return view.tiers.map(formatTier);
  const only = lowestPrice(view);
  return only === null ? [] : [only];
}

export function reducedPrices(view: HallView): string[] {
  return (view.performance.priceReductions ?? []).map((reduction) => `${reduction.name} · ${amount(reduction.price, reduction.varies)}`);
}
