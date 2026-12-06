export type OfferTier = {quantity:number; minor:number};
export type BuyingOffer = {
  id:string; supplier:string; name:string; method:string; currency:string;
  moq:number; maximum?:number|null; baseMinor?:number|null; tiers:OfferTier[];
  location?:string; leadDays?:number|null; pickup?:string; shipping:string[];
  custom?:boolean; accepting?:boolean;
};

export function buyingQuantity(value: string | number | null) {
  const quantity=Number(value);
  return Number.isSafeInteger(quantity) && quantity>=1 && quantity<=1000000 ? quantity : null;
}

export function validOfferTiers(tiers:OfferTier[], moq:number) {
  const counts=new Map<number,number>();
  for(const tier of tiers) counts.set(tier.quantity,(counts.get(tier.quantity) ?? 0)+1);
  return tiers.filter(tier=>buyingQuantity(tier.quantity)!==null && tier.quantity>=moq && counts.get(tier.quantity)===1 &&
    Number.isSafeInteger(tier.minor) && tier.minor>=0).sort((left,right)=>left.quantity-right.quantity);
}

export function offerAmount(offer:BuyingOffer, quantity:number|null) {
  const tiers=validOfferTiers(offer.tiers,offer.moq);
  const eligibility=quantity===null ? "invalid" : quantity<offer.moq ? "below" :
    offer.maximum!=null && quantity>offer.maximum ? "above" : "eligible";
  if (eligibility!=="eligible" || quantity===null || offer.method==="Quote only")
    return {eligibility,tiers,tier:undefined,subtotal:null};
  const tier=tiers.filter(entry=>entry.quantity<=quantity).at(-1) ??
    (offer.baseMinor!=null && Number.isSafeInteger(offer.baseMinor) && offer.baseMinor>=0
      ? {quantity:offer.moq,minor:offer.baseMinor} : undefined);
  const subtotal=tier ? tier.minor*quantity : null;
  return {eligibility,tiers,tier,subtotal:Number.isSafeInteger(subtotal) ? subtotal : null};
}

export function offerEnquiryHref(offer:Pick<BuyingOffer,"id"|"supplier">, product:string, variant:string, quantity:number, intent:URLSearchParams) {
  const params=new URLSearchParams(intent);
  params.set("supplier",offer.supplier);
  params.set("product",product);
  params.set("variant",variant);
  params.set("offer",offer.id);
  params.set("qty",String(quantity));
  params.set("new","1");
  return "/account/journey?"+params;
}
