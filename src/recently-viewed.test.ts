import { beforeEach, describe, expect, it } from "vitest";
import { normalizeRecent, recentProducts } from "./recent-history";
import { useDemo } from "./store";

beforeEach(() => useDemo.setState({ recent: [], recentByAccount: {}, cart: {}, liked: [] }));

describe("recent product history", () => {
  it("starts empty, deduplicates revisits and caps history at eight", () => {
    expect(useDemo.getState().recent).toEqual([]);
    const ids = Array.from({ length: 9 }, (_, number) => `product-${number}`);
    const { visit } = useDemo.getState();
    ids.forEach((id) => visit(id));
    expect(useDemo.getState().recent).toEqual(ids.slice(1).reverse());
    visit(ids[1]);
    visit(ids[1]);
    expect(useDemo.getState().recent).toEqual([ids[1], ...ids.slice(2).reverse()]);
  });

  it("clears only the active history", () => {
    const { visit, clearRecent } = useDemo.getState();
    useDemo.setState({ cart: { "globe-lamp": 2 }, liked: ["globe-lamp"] });
    visit("globe-lamp");
    visit("stoneware-cups", "buyer-a");
    visit("everyday-tote", "buyer-b");
    clearRecent("buyer-a");
    expect(useDemo.getState()).toMatchObject({
      recent: ["globe-lamp"], recentByAccount: { "buyer-a": [], "buyer-b": ["everyday-tote"] },
      cart: { "globe-lamp": 2 }, liked: ["globe-lamp"],
    });
    clearRecent();
    expect(useDemo.getState().recent).toEqual([]);
    expect(useDemo.getState().recentByAccount["buyer-b"]).toEqual(["everyday-tote"]);
  });

  it("normalizes old history and resolves current products in visit order", () => {
    expect(normalizeRecent(null)).toEqual([]);
    expect(normalizeRecent(["globe-lamp", undefined, "", "globe-lamp", "stoneware-cups"])).toEqual(["globe-lamp", "stoneware-cups"]);
    expect(recentProducts(["stoneware-cups", "tiruppur", "removed-product", "globe-lamp"]).map(({ id }) => id))
      .toEqual(["stoneware-cups", "globe-lamp"]);
  });
});
