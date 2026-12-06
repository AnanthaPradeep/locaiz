import { marketClient } from "./market-foundation";
import { publishedCatalogue,publishedPageSize,type PublishedOffer } from "./sourcing/repository";
import type { BuyingOffer } from "./offer-comparison";

export async function publishedVariantOffers(product:string,variant:string) {
  const client=marketClient!;
  const repository=publishedCatalogue(client);
  const filters={productId:product,variantId:variant,includeTiers:true};
  const first=await repository.offers(filters);
  const remaining=await Promise.all(Array.from({length:Math.max(0,Math.ceil(first.total/publishedPageSize)-1)},
    (_,index)=>repository.offers({...filters,page:index+2})));
  const offers=[...new Map([first,...remaining].flatMap(page=>page.items).map(offer=>[offer.id,offer])).values()];
  const placeIds=[...new Set(offers.flatMap(offer=>[offer.sourcing_businesses.base_id,offer.pickup_id]).filter((id):id is string=>!!id))];
  const locations=placeIds.length ? await client.from("sourcing_places").select("id,name").in("id",placeIds) : null;
  const places=new Map(locations?.data?.map(({id,name})=>[id,name]) ?? []);
  return {items:offers,comparison:offers.map(offer=>publishedBuyingOffer(offer,places))};
}

function publishedBuyingOffer(offer:PublishedOffer,places:Map<string,string>):BuyingOffer {
  return {
    id:offer.id,supplier:offer.sourcing_businesses.id,name:offer.sourcing_businesses.name,
    method:offer.method,currency:offer.currency,moq:offer.minimum_quantity,maximum:offer.maximum_quantity,
    baseMinor:offer.unit_price_minor,tiers:offer.sourcing_price_tiers?.map(tier=>({quantity:tier.quantity,minor:tier.unit_price_minor})) ?? [],
    location:places.get(offer.sourcing_businesses.base_id),pickup:offer.pickup_id ? places.get(offer.pickup_id) ?? "Location to be confirmed" : undefined,
    shipping:offer.shipping_countries,leadDays:offer.lead_days,custom:offer.custom_order,
    accepting:offer.sourcing_businesses.trust_state==="verified",
  };
}
