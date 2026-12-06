import { marketClient } from "./market-foundation";
import type {OfferReview,SavedOffer} from "./saved-offer-model";
import type {DomesticDestination} from "./landed-cost";

export const savedOffersHref="/account/saved-offers";
export const savedOffersPageSize=10;
export const offerIdPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function reviewBuyingOffer(id:string) {
  const {data,error}=await marketClient!.rpc("buying_offer_review",{p_offer:id});
  if(error) throw error;
  return data as OfferReview|null;
}

export async function reviewBuyingOffers(ids:string[]) {
  const {data,error}=await marketClient!.rpc("buying_offer_reviews",{p_offers:ids});
  if(error) throw error;
  return data as Record<string,OfferReview|null>;
}

export async function listSavedOffers(user:string,page:number,id?:string) {
  let query=marketClient!.from("buyer_saved_offers")
    .select("id,offer_id,requested_quantity,terms,saved_at,delivery_destination,delivery_terms",{count:"exact"})
    .eq("buyer_id",user).is("replaced_at",null);
  if(id) query=query.eq("offer_id",id);
  const start=page*savedOffersPageSize;
  const {data,count,error}=await query.order("saved_at",{ascending:false}).order("id")
    .range(start,start+savedOffersPageSize-1).overrideTypes<SavedOffer[],{merge:false}>();
  if(error) throw error;
  return {items:data,total:count ?? 0};
}

export async function saveReviewedOffer(id:string,quantity:number,version:string,replacement?:string,destination?:DomesticDestination|null) {
  const {data,error}=await marketClient!.rpc(destination ? "save_buying_offer_delivery" : "save_buying_offer",{
    p_offer:id,p_quantity:quantity,p_version:version,p_replace:replacement ?? null,
    ...(destination ? {p_destination:destination} : {}),
  });
  if(error) throw error;
  return data as {state:"saved"|"existing"|"conflict"|"changed"|"unavailable"};
}
