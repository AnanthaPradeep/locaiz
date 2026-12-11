export const packageGroups = {
  included: "Included",
  required: "Required separately",
  optional: "Optional accessories",
} as const;

export type PackageGroup = keyof typeof packageGroups;
export type PackageRow = {
  id: string;
  name: string;
  quantity: number | null;
  unit: string;
  note: string;
  accessory?: { product: string; variant: string; evidence: string };
};
export type PackageContents = Record<PackageGroup, {
  status: "unknown" | "none" | "items";
  items: PackageRow[];
}>;
export type PublishedPackage = {
  contents: PackageContents;
  source: string;
  offer: string | null;
  version?: number;
  publishedAt?: string;
  demo?: boolean;
};

export const groupKeys = Object.keys(packageGroups) as PackageGroup[];

export function emptyPackage(): PackageContents {
  return {included:{status:"unknown",items:[]},required:{status:"unknown",items:[]},optional:{status:"unknown",items:[]}};
}

export function packageIsIncomplete(contents: PackageContents) {
  return groupKeys.some(group=>contents[group].status==="unknown");
}

export function packageError(contents: PackageContents) {
  const names = new Set<string>();
  const links = new Set<string>();
  for (const group of groupKeys) {
    const {status,items}=contents[group];
    if ((status==="items")!==Boolean(items.length)) return "Choose a group status that matches its items.";
    for (const item of items) {
      const name=item.name.trim().replace(/\s+/g," ").toLowerCase();
      if (!name || names.has(name)) return "Enter unique item names across the package.";
      names.add(name);
      if (item.quantity!==null && (!Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>1000000 || !item.unit.trim()))
        return "Enter a positive whole quantity and its unit.";
      if (item.accessory) {
        const {product,variant,evidence}=item.accessory;
        if (group==="included" || !product.trim() || !variant.trim() || !evidence.trim()) return "Enter the exact compatible SKU and evidence.";
        const key=JSON.stringify([product,variant]);
        if (links.has(key)) return "Use each linked accessory once per package.";
        links.add(key);
      }
    }
  }
  return null;
}

export function accessoryHref(accessory: NonNullable<PackageRow["accessory"]>) {
  return "/listing/shop/"+encodeURIComponent(accessory.product)+"?"+new URLSearchParams({item:accessory.product,sku:accessory.variant});
}
