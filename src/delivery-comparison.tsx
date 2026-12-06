import { useState,type FormEvent } from "react";
import { domesticDestination,destinationLabel,landedCost,type DeliveryMode,type DeliveryTerms,type DomesticDestination } from "./landed-cost";
import type { BuyingOffer } from "./offer-comparison";
import { formatMinor } from "./sourcing/catalog";

export function DeliveryDestinationForm({initial,change}:{initial?:DomesticDestination|null;change:(destination:DomesticDestination|null)=>void}){
  const [error,setError]=useState("");
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const destination=domesticDestination(String(data.get("city") ?? ""),String(data.get("state") ?? ""),String(data.get("pin") ?? ""));
    if(!destination){
      setError("Enter an Indian PIN, or both city and state.");
      return;
    }
    setError("");
    change(destination);
  }
  return <form onSubmit={submit} className="delivery-destination-form">
    <fieldset>
      <legend>Deliver to · India</legend>
      <div className="journey-fields">
        <label>City<input name="city" maxLength={100} defaultValue={initial?.city} /></label>
        <label>State<input name="state" maxLength={100} defaultValue={initial?.state} /></label>
        <label>Indian PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} defaultValue={initial?.pin} /></label>
      </div>
      <div className="actions">
        <button type="submit" className="outline">Apply delivery location</button>
        <button type="reset" className="outline" onClick={()=>{setError("");change(null);}}>Clear location</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>;
}

export function DeliveryBreakdown({offer,quantity,destination,terms,mode="delivery",loading=false,error=false,asOf}:{
  offer:BuyingOffer;quantity:number|null;destination:DomesticDestination|null;terms:DeliveryTerms|null;
  mode?:DeliveryMode;loading?:boolean;error?:boolean;asOf?:number;
}){
  const result=landedCost(offer,quantity,terms,mode,asOf);
  const money=(value:number)=>formatMinor(value,offer.currency);
  if(mode==="pickup") return <div className="delivery-breakdown">
    <strong>Collect from supplier</strong>
    <p>{offer.pickup ? offer.pickup+" · Collection time and charges require confirmation." : "Pickup is not listed for this offer."}</p>
    {result.subtotal!==null && <p>Items subtotal {money(result.subtotal)}. Supplier collection charges pending.</p>}
  </div>;
  if(!destination) return null;
  return <div className="delivery-breakdown" aria-live="polite">
    <strong>{destinationLabel(destination)}</strong>
    {loading ? <p>Checking current delivery charges</p> : error ? <p>Could not check delivery charges</p> : <>
      <dl className="pdp-facts">
        <div><dt>Delivery charge</dt><dd>{result.delivery!==null ? money(result.delivery)+" · Seller confirmed" :
          terms?.serviceable===false || !offer.shipping.includes("IN") ? "Delivery to this destination is not listed" : "Delivery quote required for this location"}</dd></div>
        <div><dt>Taxes</dt><dd>{result.rate?.taxTreatment==="included" ? "Included in published prices" : result.tax!==null ? money(result.tax) : "Not confirmed"}</dd></div>
        <div><dt>Other mandatory charges</dt><dd>{result.other!==null ? money(result.other) : "Not confirmed"}</dd></div>
        <div><dt>Delivered total</dt><dd>{result.total===null ? "Not confirmed" : money(result.total)}</dd></div>
      </dl>
      {result.total===null && result.known!==null && <p>Known subtotal {money(result.known)} · {result.delivery===null ? "Delivery pending" : "Some charges pending"}</p>}
      {result.rate?.expiresAt && <p>Delivery charge expires <time dateTime={result.rate.expiresAt}>{new Date(result.rate.expiresAt).toLocaleString()}</time></p>}
    </>}
  </div>;
}
