import { describe, expect, test } from "vitest";
import { publicShareUrl, requestedProductVariant, shareVariantPath } from "./product-share";
import { restockHref } from "./restock-model";

describe("public variant links",()=>{
  test.each(["standard","gift"])("routes to the exact %s variant",variant=>{
    expect(shareVariantPath("studio-headphones",variant))
      .toBe("/listing/shop/studio-headphones?item=studio-headphones&sku="+variant);
    expect(shareVariantPath("studio-headphones",variant)).toBe(restockHref("studio-headphones",variant));
    expect(restockHref("studio-headphones",variant,true)).toContain("restocked=1");
  });

  test("preserves case and encodes the authoritative SKU without adding query fields",()=>{
    const sku = "Gift + brass & clay";
    const route = shareVariantPath("market-brass",sku)!;
    const shared = new URL("https://example.test"+route);
    expect([...shared.searchParams]).toEqual([["item","market-brass"],["sku",sku]]);
  });

  test.each([["../shop","gift"],["","gift"],["studio-headphones",""],["studio-headphones","\u0000gift"]])(
    "rejects malformed identifiers", (product,sku)=>{
      expect(shareVariantPath(product,sku)).toBeNull();
    },
  );

  test.each([
    ["/locaiz/","https://example.test/locaiz/?token=private#/listing/shop/p?qty=8","https://example.test/locaiz/"],
    ["./","https://example.test/preview/index.html?token=private","https://example.test/preview/"],
    ["./","http://127.0.0.1:4173/#/listing/shop/p?restocked=1","http://127.0.0.1:4173/"],
  ])("keeps the deployment directory and strips browser context", (base,page,entry)=>{
    const route=shareVariantPath("studio-headphones","gift");
    const href=publicShareUrl("#"+route,base,new URL(page));
    expect(href).toBe(entry+"#"+route);
  });

  test("rejects a non-PDP route and a different public origin",()=>{
    const page=new URL("https://example.test/locaiz/");
    expect(publicShareUrl("#/account","./",page)).toBeNull();
    expect(publicShareUrl("#/listing/shop/studio-headphones","https://other.test/",page)).toBeNull();
  });

  test("rejects a SKU scoped to a different product and keeps legacy SKU-only routes",()=>{
    expect(requestedProductVariant(new URLSearchParams("item=another&sku=gift"),"studio-headphones")).toBe("");
    expect(requestedProductVariant(new URLSearchParams("sku=GIFT"),"market-brass")).toBe("GIFT");
    expect(requestedProductVariant(new URLSearchParams(),"market-brass")).toBeNull();
  });
});
