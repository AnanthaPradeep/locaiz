import type { Listing } from "./catalog";
import { offers, products, type Offer, type Product } from "./sourcing/catalog";

type LegacyVariantId = "standard" | "gift" | "desk-kit";
type VariantFixture = { stock: number; surcharge: number; photos?: string[] };
type RetailFixture = {
  subcategory: string;
  together?: { variantId: string; listingId: string };
  variants: Partial<Record<LegacyVariantId, VariantFixture>>;
};

const retail: Record<string, RetailFixture> = {
  "usb-c-hub": { subcategory: "Computer accessories", variants: {
    standard: { stock: 8, surcharge: 0 },
    "desk-kit": { stock: 4, surcharge: 350 },
  } },
  "studio-headphones": { subcategory: "Headphones", variants: {
    standard: { stock: 16, surcharge: 0, photos: ["headphones", "hero"] },
    gift: { stock: 5, surcharge: 150, photos: ["hero", "headphones"] },
  } },
  "stoneware-cups": { subcategory: "Drinkware", together: { variantId: "standard", listingId: "cup-club" }, variants: {
    standard: { stock: 24, surcharge: 0 },
    gift: { stock: 8, surcharge: 150 },
  } },
  "globe-lamp": { subcategory: "Lighting", variants: {
    standard: { stock: 10, surcharge: 0 },
    gift: { stock: 0, surcharge: 150 },
  } },
  "everyday-tote": { subcategory: "Bags", together: { variantId: "standard", listingId: "tote-club" }, variants: {
    standard: { stock: 32, surcharge: 0 },
    gift: { stock: 12, surcharge: 150 },
  } },
};

const variantLabels = { standard: "Standard", gift: "Gift packaging", "desk-kit": "Desk Kit" } as const;

export function retailSubcategory(productId: string) {
  return retail[productId]?.subcategory;
}

export function togetherListing(productId: string, variantId: string) {
  const deal = retail[productId]?.together;
  return deal?.variantId === variantId ? deal.listingId : undefined;
}

export type ProductSourcing = { product: Product | undefined; offers: Offer[] };

export function productSourcing(productId: string, variantId: string = "standard"): ProductSourcing {
  const product = products.find((entry) => entry.legacyId === productId);
  return {
    product,
    offers: product && variantId === "standard" ? offers.filter((offer) => offer.productId === product.id) : [],
  };
}

export type RetailVariant = {
  id: string;
  label: string;
  sku: string;
  photos: string[];
  price: number;
  stock: number;
  cartKey: string;
};

export function availableCartUnits(variant: RetailVariant, cart: Record<string, number>) {
  return Math.max(0, Math.min(99, variant.stock) - (cart[variant.cartKey] ?? 0));
}

export function demoCartLines(cart: Record<string, number>, catalogue: readonly Listing[]) {
  return Object.entries(cart).flatMap(([key, quantity]) => {
    if (quantity <= 0) return [];
    const product = catalogue.find(item => item.section === "shop" && item.id === key.split(":")[0]);
    const variant = product && retailVariants(product).find(entry => entry.cartKey === key);
    return product && variant ? [{ key, product, quantity, variant: variant.label, price: variant.price,
      stock: variant.stock, photo: variant.photos[0], sku: variant.sku }] : [];
  });
}

export function demoCartSubtotal(lines: readonly {price:number; quantity:number}[]) {
  return lines.reduce((total,line) => total + line.price * line.quantity, 0);
}

export type DemoCartAddition =
  | { ok: false; reason: "invalid" | "unavailable" | "limit"; remaining: number }
  | { ok: true; key: string; product: string; variant: string; sku: string; photo?: string;
      quantity: number; unitPrice: number; lineSubtotal: number; cartSubtotal: number };

export function retailVariants(item: Listing): RetailVariant[] {
  if (item.demoVariants) {
    return item.demoVariants.map((variant) => ({
      id: variant.id,
      label: variant.label,
      sku: `${item.id}-${variant.id}`,
      photos: item.image ? [item.image] : [],
      price: (item.price ?? 0) + variant.surcharge,
      stock: variant.stock,
      cartKey: `${item.id}:${variant.id}`,
    }));
  }
  const ids = Object.keys(retail[item.id]?.variants ?? {standard:true}) as LegacyVariantId[];
  return ids.map((id) => {
    const variant = retail[item.id]?.variants[id];
    return {
      id,
      label: variantLabels[id],
      sku: `${item.id}-${id}`,
      photos: variant?.photos?.map((photo) => photo === "headphones" ? item.image ?? photo : photo) ?? (item.image ? [item.image] : []),
      price: (item.price ?? 0) + (variant?.surcharge ?? 0),
      stock: variant?.stock ?? item.demoStock ?? 0,
      // Keep the original Standard key so persisted demo carts remain readable.
      cartKey: id === "standard" ? item.id : `${item.id}:${id}`,
    };
  });
}
