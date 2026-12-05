import { describe, expect, it } from "vitest";
import { restockHref, demoRestockTransition } from "./restock-model";

describe("variant restock links",()=>{
  it("encodes the exact variant, including reserved characters",()=>{
    const url=new URL(restockHref("market-lamp","GIFT/+ &",true),"https://example.test/locaiz/");
    expect(url.pathname).toBe("/listing/shop/market-lamp");
    expect(url.searchParams.get("item")).toBe("market-lamp");
    expect(url.searchParams.get("sku")).toBe("GIFT/+ &");
    expect(url.searchParams.get("restocked")).toBe("1");
  });
});

describe("restock demo transitions",()=>{
  it("requires an active subscription and delivers once",()=>{
    expect(demoRestockTransition("idle","simulate")).toBe("idle");
    const active=demoRestockTransition("idle","subscribe");
    expect(active).toBe("active");
    expect(demoRestockTransition(active,"subscribe")).toBe("active");
    const notified=demoRestockTransition(active,"simulate");
    expect(notified).toBe("notified");
    expect(demoRestockTransition(notified,"simulate")).toBe("notified");
  });

  it("cancels only the active alert and retains history until reset",()=>{
    expect(demoRestockTransition("active","cancel")).toBe("idle");
    expect(demoRestockTransition("notified","cancel")).toBe("notified");
    expect(demoRestockTransition("notified","reset")).toBe("idle");
  });
});
