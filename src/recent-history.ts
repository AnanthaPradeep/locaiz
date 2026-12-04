import { findListings } from "./catalog";

export function normalizeRecent(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0, 8);
}

export function recentProducts(recent: readonly string[], includeAlertSample = false) {
  const byId = new Map(findListings("", "shop", undefined, undefined, includeAlertSample).map((product) => [product.id, product]));
  return normalizeRecent(recent).flatMap((id) => {
    const product = byId.get(id);
    return product ? [product] : [];
  });
}
