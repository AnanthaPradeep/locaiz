import { offerAmount, type BuyingOffer } from "./offer-comparison";
import { formatMinor } from "./sourcing/catalog";
import { deliveryParams,type DeliveryTerms,type DomesticDestination } from "./landed-cost";

export type SavedOfferTerms=BuyingOffer & {
  product:string; productName:string; variant:string; variantName:string;
  pickupId:string|null; expiresAt:string|null;
};
export type OfferReview={terms:SavedOfferTerms;version:string};
export type SavedOffer={
  id:string;offer_id:string;requested_quantity:number;terms:SavedOfferTerms;saved_at:string;
  delivery_destination?:DomesticDestination|null;delivery_terms?:DeliveryTerms|null;
};

export function savedOfferProductHref(product:string,variant:string,quantity:number,compare=false,destination?:DomesticDestination|null) {
  const params=new URLSearchParams({item:product,sku:variant,qty:String(quantity)});
  if(destination) deliveryParams(destination).forEach((value,key)=>params.set(key,value));
  if(compare) params.set("compareOffers","1");
  return "/listing/shop/"+encodeURIComponent(product)+"?"+params;
}

function termValues(terms:SavedOfferTerms,quantity:number) {
  const {tier,subtotal,eligibility,tiers}=offerAmount(terms,quantity);
  const money=(minor:number|null|undefined)=>minor==null ? "Not published" : formatMinor(minor,terms.currency);
  return {
    "Buying method":terms.method,
    "Currency":terms.currency,
    "Minimum order":String(terms.moq)+" units",
    "Maximum order":terms.maximum==null ? "Not published" : String(terms.maximum)+" units",
    "Published base price":money(terms.baseMinor),
    "Published price tiers":tiers.map(entry=>entry.quantity+"+ at "+money(entry.minor)).join(", ") || "None published",
    "Applied unit price":tier ? money(tier.minor)+" ("+tier.quantity+"+ units)" : "Unavailable at this quantity",
    "Items subtotal":subtotal===null ? "Unavailable" : money(subtotal),
    "Quantity eligibility":eligibility==="below" ? "Below MOQ" : eligibility==="above" ? "Above maximum" : "Within published limits",
    "Production lead time":terms.leadDays==null ? "Not confirmed" : terms.leadDays+" days",
    "Pickup":terms.pickupId ? terms.pickup || "Location not confirmed" : "Not offered in published terms",
    "Shipping destinations":[...new Set(terms.shipping)].sort().join(", ") || "Not confirmed",
    "Custom order":terms.custom ? "Offered" : "Not listed",
    "Offer expiry":terms.expiresAt ? new Date(terms.expiresAt).toISOString() : "No published expiry",
  };
}

function comparableTerms(terms:SavedOfferTerms,quantity:number) {
  const {tier,subtotal,eligibility,tiers}=offerAmount(terms,quantity);
  return {
    "Buying method":terms.method,
    "Currency":terms.currency,
    "Minimum order":terms.moq,
    "Maximum order":terms.maximum ?? null,
    "Published base price":[terms.currency,terms.baseMinor ?? null],
    "Published price tiers":[terms.currency,tiers],
    "Applied unit price":tier ? [terms.currency,tier] : null,
    "Items subtotal":subtotal===null ? null : [terms.currency,subtotal],
    "Quantity eligibility":eligibility,
    "Production lead time":terms.leadDays ?? null,
    "Pickup":[terms.pickupId,terms.pickup ?? null],
    "Shipping destinations":[...new Set(terms.shipping)].sort(),
    "Custom order":!!terms.custom,
    "Offer expiry":terms.expiresAt ? Date.parse(terms.expiresAt) : null,
  };
}

export function savedOfferRows(saved:SavedOfferTerms,current:SavedOfferTerms|null,quantity:number) {
  const before=termValues(saved,quantity);
  const after=current ? termValues(current,quantity) : null;
  const savedValues=comparableTerms(saved,quantity);
  const currentValues=current ? comparableTerms(current,quantity) : null;
  return (Object.keys(before) as (keyof typeof before)[]).map(label=>({
    label,saved:before[label],current:after?.[label] ?? null,
    changed:!!currentValues && JSON.stringify(savedValues[label])!==JSON.stringify(currentValues[label]),
  }));
}
