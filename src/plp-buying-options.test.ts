import { expect, it } from "vitest";
import { cardBuyingAction } from "./plp-buying-options";

const url = "/listing/shop/example?sku=gift";
const variant = { id: "gift", label: "Gift", sku: "example-gift", photos: [], price: 500, stock: 4, cartKey: "example:gift" };

it("requires a choice and keeps stock limits attached to the chosen SKU", () => {
  expect(cardBuyingAction({ url, remaining: 0, restock: false }).kind).toBe("choose");
  expect(cardBuyingAction({ url, variant, remaining: 1, restock: false })).toMatchObject({ kind: "cart", disabled: false, variant });
  expect(cardBuyingAction({ url, variant, remaining: 0, restock: false })).toMatchObject({ kind: "cart", disabled: true });
});

it("uses exact recovery and enquiry links where supported", () => {
  const soldOut = { ...variant, stock: 0 };
  expect(cardBuyingAction({ url, variant: soldOut, restock: true, remaining: 0 })).toMatchObject({ label: "Notify Me", href: url });
  expect(cardBuyingAction({ url, variant: soldOut, nearby: "/nearby", restock: false, remaining: 0 })).toMatchObject({ label: "Check Nearby Stock", href: "/nearby" });
  expect(cardBuyingAction({ url, variant, quote: { label: "Request a Quote", href: "/connect" }, restock: false, remaining: 4 }))
    .toMatchObject({ label: "Request a Quote", href: "/connect" });
});
