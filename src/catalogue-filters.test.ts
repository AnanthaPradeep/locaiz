import { expect, it } from "vitest";
import { findListings } from "./catalog";
import { catalogueFilters } from "./catalogue-filters";

const items = findListings("", "shop");

it("combines values within a facet and intersects separate facets", () => {
  const params = new URLSearchParams("category=Electronics+%26+Audio&category=Home+Decor+%26+Furniture&variant=Gift+packaging&maxPrice=5500");
  const ids = catalogueFilters(items, params, false).filtered.map(item => item.id);
  expect(ids).toContain("studio-headphones");
  expect(ids).toContain("globe-lamp");
  expect(ids).not.toContain("everyday-tote");
});

it("requires the same offer to satisfy supplier city and minimum order filters", () => {
  const params = new URLSearchParams("supplierCity=Surat&maxMoq=1");
  const includesMat = () => catalogueFilters(items, params, false).filtered.some(item => item.id === "pattamadai-mat");
  expect(includesMat()).toBe(false);
  params.set("maxMoq", "20");
  expect(includesMat()).toBe(true);
});
