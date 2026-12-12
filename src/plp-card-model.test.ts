import { describe, expect, it } from "vitest";
import { findListings } from "./catalog";
import { cardVariants, resolveCardSelection } from "./plp-card-model";

const product = (id: string) => findListings("", "shop").find(item => item.id === id)!;

describe("PLP card selection", () => {
  it("keeps exact price, media, stock and navigation in one selection", () => {
    const headphones = product("studio-headphones");
    const initial = resolveCardSelection(headphones, "", {});
    expect(initial.variant).toBeUndefined();
    expect(initial.price).toBe("From ₹4,999");
    expect(initial.rating).toMatchObject({ average_rating: 4.5, review_count: 4 });
    const gift = resolveCardSelection(headphones, "gift", { "studio-headphones:gift": 2 });
    expect(gift).toMatchObject({ price: "₹5,149", remaining: 3, variant: { id: "gift", stock: 5 } });
    expect(gift.image?.src).toMatch(/hero\.webp$/);
    expect(gift.url).toContain("sku=gift");
    expect(gift.nearby).toContain("variant=Gift+packaging");
    expect(resolveCardSelection(headphones, "removed", {}).variant).toBeUndefined();
  });

  it("keeps a sold-out choice and resolves quote price without a retail price", () => {
    const lamp = resolveCardSelection(product("globe-lamp"), "gift", {});
    expect(lamp).toMatchObject({ remaining: 0, variant: { id: "gift", stock: 0 } });
    expect(lamp.rating).toBeUndefined();
    expect(lamp.url).toContain("sku=gift");
    const quote = resolveCardSelection(product("cnc-router"), "", {});
    expect(quote.price).toBe("Quote required");
    expect(quote.quote?.href).toContain("product=Benchtop+CNC+Router");
  });

  it("shows four options initially and retains the complete list", () => {
    const options = [1, 2, 3, 4, 5, 6];
    expect(cardVariants(options, false)).toEqual([1, 2, 3, 4]);
    expect(cardVariants(options, true)).toEqual(options);
  });
});
