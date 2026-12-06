export type VariantPrice = {
  amountMinor: number;
  currency: string;
  supplier?: string;
  method?: string;
  moq?: number;
  tiered?: boolean;
  custom?: boolean;
};

export function variantPriceDifference(first: VariantPrice|null, second: VariantPrice|null) {
  if (!first || !second || first.currency!==second.currency || first.supplier!==second.supplier ||
      first.method!==second.method || first.moq!==second.moq || first.tiered || second.tiered ||
      first.custom || second.custom) return null;
  return second.amountMinor-first.amountMinor;
}

export function comparisonPair(ids: readonly string[], selected: string): [string,string] | null {
  const distinct=[...new Set(ids.filter(Boolean))];
  const first=distinct.includes(selected) ? selected : distinct[0];
  const second=distinct.find(id=>id!==first);
  return first && second ? [first,second] : null;
}

export function comparisonAttributes(first: Record<string,unknown>, second: Record<string,unknown>) {
  function value(raw:unknown) {
    return typeof raw==="string" && raw.trim() ? raw : typeof raw==="number" && Number.isFinite(raw) ? String(raw) : null;
  }
  return [...new Set([...Object.keys(first),...Object.keys(second)])].sort().flatMap(label=>{
    const left=value(Object.hasOwn(first,label) ? first[label] : null);
    const right=value(Object.hasOwn(second,label) ? second[label] : null);
    return left===null && right===null ? [] : [{label,left,right,different:left!==null && right!==null && left!==right}];
  });
}
