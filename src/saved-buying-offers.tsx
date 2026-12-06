import { useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { Link,useSearchParams } from "react-router-dom";
import { MarketGate } from "./market-account";
import { marketClient } from "./market-foundation";
import { buyingQuantity,offerEnquiryHref } from "./offer-comparison";
import { listSavedOffers,offerIdPattern,reviewBuyingOffer,reviewBuyingOffers,savedOffersHref,savedOffersPageSize,saveReviewedOffer } from "./saved-offers-api";
import { savedOfferProductHref,savedOfferRows,type SavedOffer } from "./saved-offer-model";
import { DeliveryBreakdown,DeliveryDestinationForm } from "./delivery-comparison";
import { deliveryParams,destinationFromParams,destinationLabel,type DomesticDestination } from "./landed-cost";
import { reviewOfferDelivery,useOfferDelivery } from "./offer-delivery-api";

type Candidate={id:string;product:string;variant:string;supplier:string;quantity:number;destination?:DomesticDestination|null};

export function saveOfferHref(candidate:Candidate) {
  const params=new URLSearchParams({
    offer:candidate.id,product:candidate.product,variant:candidate.variant,supplier:candidate.supplier,qty:String(candidate.quantity),
  });
  if(candidate.destination) deliveryParams(candidate.destination).forEach((value,key)=>params.set(key,value));
  return savedOffersHref+"?"+params;
}

function OfferReviewTable({offer,current,quantity}: {offer:SavedOffer["terms"];current?:SavedOffer["terms"]|null;quantity:number}) {
  const rows=savedOfferRows(offer,current ?? null,quantity);
  if(current===undefined) return <dl className="pdp-facts">{rows.map(row=>
    <div key={row.label}><dt>{row.label}</dt><dd>{row.saved}</dd></div>)}</dl>;
  return <table className="saved-offer-review-table" role="table">
    <caption className="sr-only">Historical and current offer terms</caption>
    <thead><tr><th scope="col">Term</th><th scope="col">When saved</th><th scope="col">Current published terms</th></tr></thead>
    <tbody role="rowgroup">{rows.map(row=><tr key={row.label} role="row">
      <th scope="row" role="rowheader">{row.label}{row.changed && <small> Changed</small>}</th>
      <td role="cell"><span aria-hidden="true">When saved</span>{row.saved}</td>
      <td role="cell"><span aria-hidden="true">Current published terms</span>{row.current ?? "Unavailable"}</td>
    </tr>)}</tbody>
  </table>;
}

export function SaveOfferReview({user,candidate}: {user:string;candidate:Candidate}) {
  const client=useQueryClient();
  const [feedback,setFeedback]=useState("");
  const reviewed=useQuery({
    queryKey:["market","buying-offer-save-review",candidate.id,candidate.destination,candidate.quantity],
    queryFn:async()=>{
      if(candidate.destination) return reviewOfferDelivery(candidate.id,candidate.destination,candidate.quantity);
      const offer=await reviewBuyingOffer(candidate.id);
      return offer && {...offer,delivery:null,deliveryVersion:offer.version};
    },
    refetchOnMount:"always",refetchOnWindowFocus:false,
  });
  const saved=useQuery({
    queryKey:["market","saved-offers",user,"offer",candidate.id],queryFn:()=>listSavedOffers(user,0,candidate.id),
  });
  const existing=saved.data?.items[0];
  const terms=reviewed.data?.terms;
  const matching=terms?.product===candidate.product && terms.variant===candidate.variant && terms.supplier===candidate.supplier;
  const sameLocation=!candidate.destination || !!existing?.delivery_destination &&
    destinationLabel(candidate.destination).toLowerCase()===destinationLabel(existing.delivery_destination).toLowerCase();
  const save=useMutation({
    mutationFn:()=>saveReviewedOffer(candidate.id,candidate.quantity,reviewed.data!.deliveryVersion,existing?.id,candidate.destination),
    onSuccess:async(result)=>{
      if(result.state==="saved" || result.state==="existing"){
        setFeedback(result.state==="saved" ? "Offer saved for "+candidate.quantity+" units." : "Already saved.");
        await client.invalidateQueries({queryKey:["market","saved-offers",user]});
      } else if(result.state==="changed" || result.state==="unavailable"){
        setFeedback("Current offer terms changed. Review the refreshed terms before saving.");
        await reviewed.refetch();
      } else {
        setFeedback("Your saved offer changed. Review the latest saved quantity.");
        await saved.refetch();
      }
    },
  });
  if(reviewed.isFetching || saved.isPending) return <p role="status">Checking current offer terms</p>;
  if(reviewed.isError || saved.isError) return <div>
    <p role="alert">Offer details could not be checked.</p>
    <button className="outline" onClick={()=>{void reviewed.refetch();void saved.refetch();}}>Retry offer</button>
  </div>;
  if(!terms || !matching) return <p role="status">This offer is no longer available for this product and variant.</p>;
  return <section className="record saved-offer-review" aria-label="Review offer before saving">
    <h3>{terms.productName} · {terms.variantName}</h3>
    <p>{terms.name} · {candidate.quantity} requested units</p>
    <p>Review the current published terms. Saving keeps a historical snapshot.</p>
    <OfferReviewTable offer={terms} quantity={candidate.quantity} />
    {candidate.destination && <DeliveryBreakdown offer={terms} quantity={candidate.quantity} destination={candidate.destination} terms={reviewed.data?.delivery ?? null} />}
    {existing?.requested_quantity===candidate.quantity && sameLocation ? <p role="status">Already saved for {candidate.quantity} units.</p> :
      <div className="actions">
        {existing && <p>Currently saved for {existing.requested_quantity} units.</p>}
        {existing?.delivery_destination && <p>Saved location: {destinationLabel(existing.delivery_destination)}</p>}
        <button className="button" disabled={save.isPending} onClick={()=>save.mutate()}>
          {save.isPending ? "Saving…" : existing ? "Replace saved offer" : "Save current offer"}
        </button>
      </div>}
    {feedback && <p role="status">{feedback}</p>}
    {save.isError && <p role="alert">Offer could not be saved. Try again.</p>}
    <Link to={savedOffersHref}>View Saved Offers</Link>
  </section>;
}

function SavedOfferReview({row}: {row:SavedOffer}) {
  const [location,setLocation]=useState(row.delivery_destination ?? null);
  const delivery=useOfferDelivery([row.offer_id],location,row.requested_quantity);
  const currentDelivery=delivery.data?.[row.offer_id] ?? null;
  const current=useQuery({
    queryKey:["market","buying-offer-review",row.offer_id],queryFn:()=>reviewBuyingOffer(row.offer_id),
    refetchOnMount:"always",refetchOnWindowFocus:false,
  });
  const terms=current.data?.terms;
  const matched=terms?.product===row.terms.product && terms.variant===row.terms.variant && terms.supplier===row.terms.supplier ? terms : null;
  const loading=current.isFetching;
  const unavailable=current.isSuccess && !loading && !matched;
  const checked=!!matched && !loading && !current.isError;
  const changed=checked && savedOfferRows(row.terms,matched,row.requested_quantity).some(term=>term.changed);
  return <section className="saved-offer-review" aria-label="Saved Offer Review">
    <h3>Saved Offer Review</h3>
    {loading && <p role="status">Checking current terms</p>}
    {unavailable && <p role="status">Offer unavailable. The saved terms remain in your history.</p>}
    {current.isError && <p role="alert">Could not recheck this offer. Your saved terms are still available.</p>}
    {checked && <p role="status">{changed ? "Published terms changed." : "No changes to published terms."}</p>}
    {!!current.dataUpdatedAt && !current.isError && !loading && <p>Last checked <time dateTime={new Date(current.dataUpdatedAt).toISOString()}>{new Date(current.dataUpdatedAt).toLocaleString()}</time></p>}
    <OfferReviewTable offer={row.terms} current={checked ? matched : null} quantity={row.requested_quantity} />
    {checked && row.requested_quantity<matched!.moq && <p>Your saved quantity is below the supplier’s current minimum order.</p>}
    {row.delivery_destination ? <div>
      <h4>Delivery terms when saved</h4>
      <DeliveryBreakdown offer={row.terms} quantity={row.requested_quantity} destination={row.delivery_destination} terms={row.delivery_terms ?? null} asOf={Date.parse(row.saved_at)} />
    </div> : <p>Delivery location was not recorded when saved. Shipping quote pending.</p>}
    {!row.delivery_destination && <DeliveryDestinationForm change={setLocation} />}
    {location && <div>
      <h4>Current delivery terms</h4>
      <DeliveryBreakdown offer={matched ?? row.terms} quantity={row.requested_quantity} destination={location}
        terms={checked ? currentDelivery : null} loading={loading || delivery.isFetching} error={current.isError || delivery.isError} />
      {row.delivery_terms?.rate && checked && delivery.isSuccess && !delivery.isFetching &&
        (!currentDelivery?.rate ? <p>Previous delivery charge is no longer confirmed.</p> :
          row.delivery_terms.rate.feeMinor!==currentDelivery.rate.feeMinor && <p>Published delivery charge changed.</p>)}
    </div>}
    <div className="actions">
      <button className="outline" disabled={loading || delivery.isFetching} onClick={()=>{void current.refetch();if(location) void delivery.refetch();}}>{current.isError || delivery.isError ? "Retry recheck" : "Recheck offer"}</button>
      <Link className="outline" to={savedOfferProductHref(row.terms.product,row.terms.variant,row.requested_quantity,true,location)}>Compare current offers</Link>
      <Link to={savedOfferProductHref(row.terms.product,row.terms.variant,row.requested_quantity)}>View product</Link>
      {checked && matched!.accepting && (!location || delivery.isSuccess && !delivery.isFetching) && <Link className="button" to={offerEnquiryHref(matched!,matched!.product,matched!.variant,row.requested_quantity,location ? deliveryParams(location) : new URLSearchParams())}>
        {row.requested_quantity<matched!.moq ? "Ask supplier about "+row.requested_quantity+" units" : "Continue enquiry"}
      </Link>}
    </div>
  </section>;
}

function SavedOfferCard({row,user,status}: {row:SavedOffer;user:string;status:string}) {
  const [expanded,setExpanded]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const client=useQueryClient();
  const remove=useMutation({
    mutationFn:async()=>{
      const {error}=await marketClient!.from("buyer_saved_offers").delete().eq("id",row.id).eq("buyer_id",user);
      if(error) throw error;
    },
    onSuccess:()=>client.invalidateQueries({queryKey:["market","saved-offers",user]}),
  });
  return <article className="record saved-offer-review">
    <h2>{row.terms.productName}</h2>
    <p>{row.terms.name} · {row.terms.variantName} · {row.requested_quantity} units</p>
    <p>Saved <time dateTime={row.saved_at}>{new Date(row.saved_at).toLocaleString()}</time></p>
    {!expanded && <p>{status}</p>}
    <div className="actions">
      <button className="outline" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded ? "Close review" : "Review saved offer"}</button>
      <button className="outline" onClick={()=>setConfirm(true)}>Remove saved offer</button>
    </div>
    {confirm && <div className="actions">
      <p>Remove this offer from your saved list?</p>
      <button className="button" disabled={remove.isPending} onClick={()=>remove.mutate()}>Confirm removal</button>
      <button className="outline" onClick={()=>setConfirm(false)}>Cancel</button>
    </div>}
    {remove.isError && <p role="alert">Could not remove this offer. Try again.</p>}
    {expanded && <SavedOfferReview row={row} />}
  </article>;
}

function SavedOffersList({user}: {user:string}) {
  const [page,setPage]=useState(0);
  const saved=useQuery({queryKey:["market","saved-offers",user,page],queryFn:()=>listSavedOffers(user,page)});
  const ids=saved.data?.items.map(row=>row.offer_id) ?? [];
  const current=useQuery({
    queryKey:["market","saved-offer-current",user,ids],queryFn:()=>reviewBuyingOffers(ids),
    enabled:ids.length>0,refetchOnMount:"always",refetchOnWindowFocus:false,
  });
  return <section className="saved-offer-review" aria-label="Saved offers list">
    {saved.isPending && <p role="status">Loading saved offers</p>}
    {saved.isError && <button className="outline" onClick={()=>void saved.refetch()}>Retry saved offers</button>}
    {saved.data?.total===0 && <p>No saved offers yet. Save one from Compare offers on a product page. <Link to="/shop">Browse products</Link></p>}
    {current.isError && <button className="outline" onClick={()=>void current.refetch()}>Retry current offer checks</button>}
    {saved.data?.items.map(row=>{
      const match=current.data?.[row.offer_id]?.terms;
      const sameOffer=match?.product===row.terms.product && match.variant===row.terms.variant && match.supplier===row.terms.supplier;
      const status=current.isError ? "Could not recheck this offer" : current.isFetching ? "Checking current terms" :
        !sameOffer ? "Offer unavailable" : savedOfferRows(row.terms,match,row.requested_quantity).some(term=>term.changed) ?
          "Published terms changed" : "No changes to published terms";
      return <SavedOfferCard row={row} user={user} key={row.id} status={status} />;
    })}
    {(page>0 || (saved.data?.total ?? 0)>savedOffersPageSize) && <div className="actions">
      <button className="outline" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      <span>Page {page+1}</span>
      <button className="outline" disabled={(page+1)*savedOffersPageSize>=(saved.data?.total ?? 0)} onClick={()=>setPage(page+1)}>Next</button>
    </div>}
  </section>;
}

export default function SavedOffersPage() {
  const [params]=useSearchParams();
  const id=params.get("offer") ?? "";
  const product=params.get("product") ?? "";
  const variant=params.get("variant") ?? "";
  const supplier=params.get("supplier") ?? "";
  const quantity=buyingQuantity(params.get("qty"));
  const candidate=offerIdPattern.test(id) && product && variant && offerIdPattern.test(supplier) && quantity!==null ? {id,product,variant,supplier,quantity,destination:destinationFromParams(params)} : null;
  return <MarketGate title="Saved Offers">{session=><div className="saved-offer-review">
    <Link to="/account/buying-journey">Back to My Buying Journey</Link>
    {candidate ? <SaveOfferReview key={JSON.stringify(candidate)} user={session.user.id} candidate={candidate} /> :
      id && <p role="alert">This save link is invalid.</p>}
    <SavedOffersList key={session.user.id} user={session.user.id} />
  </div>}</MarketGate>;
}
