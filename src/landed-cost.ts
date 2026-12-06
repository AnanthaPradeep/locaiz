import { offerAmount, type BuyingOffer } from "./offer-comparison";

export type DomesticDestination={country:"IN";city:string;state:string;pin:string};
export type DeliveryRate={
  id:string; currency:string; feeMinor:number; taxTreatment:"included"|"extra"|"unknown";
  taxMinor:number|null; otherMinor:number|null; expiresAt:string|null;
};
export type DeliveryTerms={serviceable:boolean;rate:DeliveryRate|null};
export type DeliveryMode="delivery"|"pickup";

export function domesticDestination(city:string,state:string,pin:string):DomesticDestination|null {
  const clean=(part:string)=>part.trim().replace(/\s+/g," ");
  city=clean(city); state=clean(state); pin=pin.trim();
  if(city.length>100 || state.length>100 || (pin && !/^[1-9]\d{5}$/.test(pin))) return null;
  if(!pin && (!city || !state)) return null;
  return {country:"IN",city,state,pin};
}

export function deliveryParams(destination:DomesticDestination,mode:DeliveryMode="delivery") {
  return new URLSearchParams({destination:"IN",city:destination.city,state:destination.state,pin:destination.pin,deliveryMode:mode});
}

export function destinationFromParams(params:URLSearchParams) {
  return params.get("destination")==="IN"
    ? domesticDestination(params.get("city") ?? "",params.get("state") ?? "",params.get("pin") ?? "") : null;
}

export function destinationLabel(destination:DomesticDestination) {
  return [destination.city,destination.state,destination.pin,"India"].filter(Boolean).join(", ");
}

const amount=(value:number|null|undefined)=>value!=null && Number.isSafeInteger(value) && value>=0 ? value : null;
export function landedCost(offer:BuyingOffer,quantity:number|null,terms:DeliveryTerms|null,mode:DeliveryMode,asOf=Date.now()) {
  const {subtotal,eligibility}=offerAmount(offer,quantity);
  const published=terms?.rate;
  const rate=mode==="delivery" && terms?.serviceable && published?.currency===offer.currency &&
    (!published.expiresAt || Date.parse(published.expiresAt)>asOf) ? published : null;
  const delivery=amount(rate?.feeMinor);
  const tax=rate?.taxTreatment==="included" ? 0 : rate?.taxTreatment==="extra" ? amount(rate.taxMinor) : null;
  const other=amount(rate?.otherMinor);
  const known=subtotal===null ? null : amount(subtotal+(delivery ?? 0)+(tax ?? 0)+(other ?? 0));
  const total=subtotal!==null && delivery!==null && tax!==null && other!==null ? known : null;
  return {subtotal,eligibility,rate,delivery,tax,other,known,total};
}
