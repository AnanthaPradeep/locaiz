import { useQuery } from "@tanstack/react-query";
import { marketClient } from "./market-foundation";
import type { DeliveryTerms, DomesticDestination } from "./landed-cost";
import type { OfferReview } from "./saved-offer-model";

export type OfferDeliveryReview=OfferReview & {delivery:DeliveryTerms;deliveryVersion:string};

export function useOfferDelivery(ids:string[],destination:DomesticDestination|null,quantity:number|null){
  return useQuery({
    queryKey:["market","offer-delivery",ids,destination,quantity],
    enabled:!!marketClient && ids.length>0 && !!destination && quantity!==null,
    refetchOnMount:"always",refetchOnWindowFocus:false,
    queryFn:async()=>{
      const {data,error}=await marketClient!.rpc("offer_delivery_details",{
        p_offers:ids,p_destination:destination,p_quantity:quantity,
      });
      if(error) throw error;
      return data as Record<string,DeliveryTerms>;
    },
  });
}

export async function reviewOfferDelivery(id:string,destination:DomesticDestination,quantity:number){
  const {data,error}=await marketClient!.rpc("buying_offer_delivery_review",{
    p_offer:id,p_destination:destination,p_quantity:quantity,
  });
  if(error) throw error;
  return data as OfferDeliveryReview|null;
}
