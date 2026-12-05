export function restockHref(product: string, variant: string, notified = false) {
  const params = new URLSearchParams({ item: product, sku: variant });
  if (notified) params.set("restocked", "1");
  return "/listing/shop/" + encodeURIComponent(product) + "?" + params;
}

export type DemoRestockStatus = "idle" | "active" | "notified";
export type DemoRestockAction = "subscribe" | "cancel" | "simulate" | "reset";

export function demoRestockTransition(status: DemoRestockStatus, action: DemoRestockAction): DemoRestockStatus {
  if (action === "reset" || (action === "cancel" && status === "active")) return "idle";
  if (action === "subscribe" && status === "idle") return "active";
  if (action === "simulate" && status === "active") return "notified";
  return status;
}
