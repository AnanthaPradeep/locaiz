import type { RetailVariant } from "./product-commerce";

type Quote = { href: string; label: string; detail?: string };

export type CardBuyingAction =
  | { kind: "link"; label: string; href: string; detail: string }
  | { kind: "choose"; label: string; detail: string }
  | { kind: "cart"; label: string; variant: RetailVariant; disabled: boolean; detail: string };

export function cardBuyingAction({ variant, quote, nearby, restock, url, remaining }: {
  variant?: RetailVariant; quote?: Quote; nearby?: string; restock: boolean; url: string; remaining: number;
}): CardBuyingAction {
  if (quote) return { kind: "link", label: quote.label, href: quote.href, detail: quote.detail ?? "Supplier terms on request" };
  if (!variant) return { kind: "choose", label: "Choose Options", detail: "Choose a variant to check demo stock" };
  if (variant.stock > 0) return { kind: "cart", label: "Add to Cart", variant, disabled: !remaining,
    detail: remaining ? `${variant.stock} in demo stock` : "Demo stock limit reached in cart" };
  return { kind: "link", label: restock ? "Notify Me" : nearby ? "Check Nearby Stock" : "View Product",
    href: !restock && nearby ? nearby : url, detail: "Out of demo stock" };
}
