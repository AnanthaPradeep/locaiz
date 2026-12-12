import { restockHref } from "./restock-model";

export function shareVariantPath(product: string, variant: string) {
  if (!/^[a-z\d][a-z\d_-]{0,99}$/i.test(product) ||
      !variant.trim() || variant.length > 200 || /[\u0000-\u001f\u007f]/.test(variant)) return null;
  return restockHref(product, variant);
}

export function publicShareUrl(routerHref: string, base: string, page: URL) {
  const entry = new URL(base, page.origin + page.pathname);
  if (!routerHref.startsWith("#/listing/shop/") || entry.origin !== page.origin ||
      !["http:", "https:"].includes(entry.protocol)) return null;
  entry.search = "";
  entry.hash = routerHref;
  return entry.href;
}

export function requestedProductVariant(params: URLSearchParams, product: string) {
  if (params.has("sku") && params.has("item") && params.get("item") !== product) return "";
  return params.get("sku");
}
