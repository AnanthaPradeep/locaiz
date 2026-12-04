import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { HomeCollection } from "./home-collection";

describe("Home collections", () => {
  it("omits an empty collection", () => {
    expect(renderToStaticMarkup(createElement(HomeCollection, { label: "Products", layout: "products", items: [] }))).toBe("");
  });

  it("renders one card with no carousel controls", () => {
    const markup = renderToStaticMarkup(createElement(HomeCollection, {
      label: "Products", layout: "products",
      items: [{ id: "basket", content: createElement("a", { href: "/shop" }, "Basket") }],
    }));
    expect(markup.match(/Basket/g)).toHaveLength(1);
    expect(markup).not.toContain("Previous");
    expect(markup).not.toContain("Next");
  });
});
