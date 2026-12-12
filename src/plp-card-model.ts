import { asset, money, type Listing } from "./catalog";
import { connectIntent, parseIntent } from "./buyer-intent";
import { demoReviewedProduct, demoReviewSummary } from "./demo-product-reviews";
import { resolveMarketplaceImage } from "./marketplace-images";
import { availableCartUnits, productSourcing, retailVariants, type RetailVariant } from "./product-commerce";
import { shareVariantPath } from "./product-share";
import { placeName, suppliers } from "./sourcing/catalog";
import { pilotId, stockEnabled, stockPath } from "./stock/config";
import { cardBuyingAction } from "./plp-buying-options";

export function listingVariantHref(item: Listing, variant?: RetailVariant) {
  return (variant && shareVariantPath(item.id, variant.id)) || `/listing/${item.section}/${item.id}`;
}

export function cardVariants<T>(variants: readonly T[], expanded: boolean) {
  return expanded ? variants : variants.slice(0, 4);
}

export function resolveCardSelection(item: Listing, explicitId: string, cart: Record<string, number>) {
  const variants = item.section === "shop" ? retailVariants(item) : [];
  const variant = variants.find(entry => entry.id === explicitId) ?? (variants.length === 1 ? variants[0] : undefined);
  const photo = variant?.photos[0];
  const prices = variants.map(entry => entry.price).filter(price => Number.isFinite(price) && price > 0);
  const price = item.quoteOnly ? "Quote required" : variant ? money(variant.price) : prices.length > 1
    ? `${new Set(prices).size > 1 ? "From " : ""}${money(Math.min(...prices))}`
    : item.price === undefined ? undefined : money(item.price);
  const source = productSourcing(item.id, variant?.id ?? "standard");
  const handmade = item.category === "Handmade & Regional";
  const customOffers = handmade && variant ? source.offers.filter(entry => entry.custom) : [];
  const offer = customOffers.length === 1 ? customOffers[0] : source.offers.length === 1 ? source.offers[0] : undefined;
  const supplier = offer && suppliers.find(entry => entry.id === offer.supplierId);
  const specs = [...new Set([
    ...(handmade && source.product ? [source.product.method, placeName(source.product.origin)] : []),
    ...Object.values(item.specifications ?? {}),
  ].filter(Boolean))].slice(0, 2);
  const url = listingVariantHref(item, variant);
  const rating = item.id === demoReviewedProduct ? demoReviewSummary : undefined;
  const nearby = variant && ["studio-headphones", "audio-pads"].includes(item.id) &&
    ["Standard", "Gift packaging"].includes(variant.label) && (!stockEnabled || pilotId === "nagercoil")
    ? stockPath(item.id, variant.label, { quantity: 1 }) : undefined;
  const custom = handmade && !!variant && !!offer?.custom;
  const quote = item.quoteOnly || custom ? {
    label: custom ? "Request Custom Order" : "Request a Quote",
    detail: supplier && offer ? `${supplier.name} · ${placeName(supplier.base)} · MOQ ${offer.moq}` : undefined,
    href: offer ? connectIntent({ ...parseIntent(new URLSearchParams()), query: item.name, item: item.id, sku: variant?.id ?? "standard", unit: "units", quantity: offer.moq }, offer.id)
      : `/connect?${new URLSearchParams({ kind: "Manufacturing", product: item.name })}`,
  } : undefined;
  const remaining = variant ? availableCartUnits(variant, cart) : 0;
  const restock = !stockEnabled && item.id === "globe-lamp" && variant?.id === "gift" && !variant.stock;
  return { variants, variant, url, price, specs, rating, nearby, quote, remaining,
    action: cardBuyingAction({ variant, quote, nearby, restock, url, remaining }),
    image: photo ? { src: asset(`images/${photo}.webp`), alt: item.name, illustrative: false } : resolveMarketplaceImage(item),
  };
}
