import { useEffect,useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "react-router-dom";
import { formatMinor } from "./sourcing/catalog";
import { buyingQuantity, offerAmount, type BuyingOffer } from "./offer-comparison";
import { useMarketSession } from "./market-account";
import { SaveOfferReview,saveOfferHref } from "./saved-buying-offers";
import { DeliveryBreakdown,DeliveryDestinationForm } from "./delivery-comparison";
import { useOfferDelivery } from "./offer-delivery-api";
import { landedCost,type DeliveryMode,type DomesticDestination } from "./landed-cost";

type OfferComparisonProps = {
  productName:string; variantName:string; offers:BuyingOffer[]; initialQuantity:number;
  destination:string; demo?:boolean;
  enquiry:(offer:BuyingOffer, quantity:number, location:DomesticDestination|null, mode:DeliveryMode)=>string;
  nearby?:(quantity:number)=>string|undefined;
  refresh?:()=>Promise<unknown>;
  initiallyOpen?:boolean;
  saveContext?:{product:string;variant:string};
  initialLocation?:DomesticDestination|null;
};

function OfferComparisonBody({productName,variantName,offers,initialQuantity,destination,demo,enquiry,nearby,saveContext,initialLocation}:OfferComparisonProps) {
  const session=useMarketSession();
  const [saveId,setSaveId]=useState<string>();
  const [quantityText,setQuantityText]=useState(String(initialQuantity));
  const [selected,setSelected]=useState(()=>offers.slice(0,3).map(offer=>offer.id));
  const quantity=buyingQuantity(quantityText);
  const [location,setLocation]=useState(initialLocation ?? null);
  const [mode,setMode]=useState<DeliveryMode>("delivery");
  const [queryQuantity,setQueryQuantity]=useState(quantity);
  useEffect(()=>{
    const request=window.setTimeout(()=>setQueryQuantity(quantity),250);
    return ()=>window.clearTimeout(request);
  },[quantity]);
  const cards=selected.flatMap(id=>offers.find(offer=>offer.id===id) ?? []);
  const delivery=useOfferDelivery(demo || mode==="pickup" ? [] : cards.map(offer=>offer.id),location,queryQuantity);
  const loading=!demo && !!location && mode==="delivery" && (queryQuantity!==quantity || delivery.isFetching);
  const stock=quantity===null ? undefined : nearby?.(quantity);
  return <>
    <p>{productName} · {variantName}{demo && " · Demo offers"}</p>
    <label className="offer-compare-quantity">Requested quantity
      <input type="number" min={1} max={1000000} step={1} value={quantityText}
        onChange={event=>setQuantityText(event.target.value)} aria-invalid={quantity===null} />
    </label>
    {quantity===null && <p role="status">Enter a whole quantity from 1 to 1,000,000.</p>}
    <DeliveryDestinationForm initial={initialLocation} change={setLocation} />
    <label>Delivery method
      <select aria-label="Delivery method" value={mode} onChange={event=>setMode(event.target.value as DeliveryMode)}>
        <option value="delivery">Domestic delivery</option><option value="pickup">Collect from supplier</option>
      </select>
    </label>
    {location && mode==="delivery" && !demo && <button className="outline" type="button" disabled={loading || quantity===null}
      onClick={()=>void delivery.refetch()}>{delivery.isError ? "Retry delivery check" : "Refresh delivery charges"}</button>}
    {offers.length>3 && <fieldset className="offer-picks">
      <legend>Choose up to three offers</legend>
      {offers.map(offer=><label key={offer.id}>
        <input type="checkbox" checked={selected.includes(offer.id)}
          disabled={selected.length===3 && !selected.includes(offer.id)}
          onChange={event=>setSelected(current=>event.target.checked ? [...current,offer.id] : current.filter(id=>id!==offer.id))} />
        {" "+offer.name+" · "+offer.method}
      </label>)}
    </fieldset>}
    {cards.length<2 && <p role="status">Select at least two offers to compare.</p>}
    {new Set(cards.map(offer=>offer.currency)).size>1 && <p>Prices not directly comparable across currencies.</p>}
    {stock && <p><Link to={stock}>Check nearby stock for this variant</Link></p>}
    <div className="offer-comparison-grid">
      {cards.map(offer=>{
        const {eligibility,tier,subtotal,tiers}=offerAmount(offer,quantity);
        const terms=loading || delivery.isError ? null : delivery.data?.[offer.id] ?? null;
        const cost=landedCost(offer,quantity,terms,mode);
        const saveLocation=mode==="delivery" ? location : null;
        return <article className="record offer-comparison-card" key={offer.id}>
          <h3>{offer.name}</h3>
          <p>{offer.location || "Location not provided"} · {offer.method}</p>
          <dl>
            <dt>Minimum order</dt><dd>{offer.moq} units{offer.maximum!=null && " · Maximum "+offer.maximum}</dd>
            <dt>Eligibility</dt><dd>{eligibility==="below" ? "MOQ not met" : eligibility==="above" ? "Above maximum quantity" :
              eligibility==="eligible" ? "Quantity within offer limits" : "Enter a valid quantity"}</dd>
            <dt>Unit price</dt><dd>{tier ? formatMinor(tier.minor,offer.currency)+" per unit · "+tier.quantity+"+ units" :
              eligibility==="eligible" ? "Quote required" : "Unavailable at this quantity"}</dd>
            <dt>Items subtotal</dt><dd>{subtotal===null ? "Unavailable" : formatMinor(subtotal,offer.currency)}</dd>
            <dt>Production lead time</dt><dd>{offer.leadDays==null ? "Lead time not confirmed" : offer.leadDays+" days"}</dd>
            <dt>Pickup</dt><dd>{offer.pickup ? "Pickup offered · "+offer.pickup : "Pickup not confirmed"}</dd>
            {!location && mode==="delivery" && <><dt>Shipping</dt><dd>{!destination ? "Shipping destination not selected" : offer.shipping.includes(destination) ?
              "Supplier lists "+destination : "Ask supplier about delivery to "+destination}. Shipping quote pending.</dd></>}
          </dl>
          <DeliveryBreakdown offer={offer} quantity={quantity} destination={location} terms={terms}
            mode={mode} loading={loading} error={delivery.isError} />
          {tiers.length>1 && <details className="pdp-disclosure">
            <summary>View all price tiers</summary>
            <ul>{tiers.map(entry=><li key={entry.quantity}>{entry.quantity}+ units — {formatMinor(entry.minor,offer.currency)} per unit</li>)}</ul>
          </details>}
          {offer.accepting===false ? <p>Supplier enquiries are not available for this offer.</p> :
            quantity!==null && (mode==="delivery" || offer.pickup) && <Link className="button" to={enquiry(offer,quantity,location,mode)}>
              {location && mode==="delivery" && cost.total===null ? "Request delivery quote" :
                eligibility==="eligible" && (offer.custom || !tier) ? "Request a quote" : "Ask supplier"}
            </Link>}
          {saveContext && quantity!==null && (session ? <button type="button" className="outline"
            aria-expanded={saveId===offer.id} onClick={()=>setSaveId(saveId===offer.id ? undefined : offer.id)}>
            {saveId===offer.id ? "Close save review" : "Save offer"}
          </button> : session===null && <Link className="outline"
            to={saveOfferHref({...saveContext,id:offer.id,supplier:offer.supplier,quantity,destination:saveLocation})}>Sign in to save</Link>)}
        </article>;
      })}
    </div>
    {saveContext && session && quantity!==null && cards.filter(offer=>offer.id===saveId).map(offer=>
      <SaveOfferReview key={JSON.stringify([offer.id,quantity,location,mode])} user={session.user.id}
        candidate={{...saveContext,id:offer.id,supplier:offer.supplier,quantity,destination:mode==="delivery" ? location : null}} />)}
    <p className="muted">Items subtotals exclude shipping and separately listed charges. Pickup and stock require confirmation.</p>
  </>;
}

export function OfferComparison(props:OfferComparisonProps) {
  const [open,setOpen]=useState(Boolean(props.initiallyOpen && props.offers.length>=2));
  const [refreshStatus,setRefreshStatus]=useState<"ready"|"checking"|"failed">("ready");
  async function refresh() {
    if (!props.refresh) return;
    setRefreshStatus("checking");
    try {
      await props.refresh();
      setRefreshStatus("ready");
    } catch {
      setRefreshStatus("failed");
    }
  }
  if(props.offers.length<2 && !open) return null;
  return <Dialog.Root open={open} onOpenChange={next=>{
    setOpen(next);
    if (next) void refresh();
  }}>
    <Dialog.Trigger className="outline">Compare offers</Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="overlay" />
      <Dialog.Content className="dialog offer-comparison-dialog">
        <div className="variant-comparison-heading"><Dialog.Title>Compare offers</Dialog.Title>
          <Dialog.Close className="outline">Close</Dialog.Close></div>
        <Dialog.Description>Review supplier terms for the selected variant.</Dialog.Description>
        {refreshStatus==="checking" ? <p role="status">Checking current offers</p> :
          refreshStatus==="failed" ? <><p role="alert">Current offers could not be checked.</p>
            <button className="outline" onClick={()=>void refresh()}>Retry offers</button></> :
          props.offers.length<2 ? <p role="status">Fewer than two offers are currently available.</p> :
          open && <OfferComparisonBody {...props} />}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
