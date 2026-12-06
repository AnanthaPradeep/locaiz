import { useState,type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { marketClient } from "./market-foundation";
import { useMarketMutation } from "./market-account";
import { domesticDestination } from "./landed-cost";
import { formatMinor } from "./sourcing/catalog";

type RateRow={
  id:string;city:string;state:string;pin:string;minimum_quantity:number;maximum_quantity:number;
  fee_minor:number;tax_treatment:"included"|"extra"|"unknown";tax_minor:number|null;other_minor:number|null;
  effective_at:string;expires_at:string|null;
};

function RateEditor({offer,revision,finish}:{offer:string;revision:RateRow|null;finish:()=>void}){
  const mutation=useMarketMutation();
  const [tax,setTax]=useState(revision?.tax_treatment ?? "unknown");
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const get=(key:string)=>String(fields.get(key) ?? "");
    const optional=(key:string)=>get(key)==="" ? null : Number(get(key));
    void mutation.run(async()=>{
      const destination=domesticDestination(get("city"),get("state"),get("pin"));
      if(!destination) throw new Error("Enter a six-digit Indian PIN or a city and state.");
      const {error}=await marketClient!.rpc("manage_offer_delivery",{
        p_offer:offer,p_previous:revision?.id ?? null,p_input:{
          destination,minimum:Number(get("minimum")),maximum:Number(get("maximum")),feeMinor:Number(get("fee")),
          taxTreatment:tax,taxMinor:tax==="extra" ? optional("tax") : null,otherMinor:optional("other"),
          effectiveAt:get("effective") ? new Date(get("effective")).toISOString() : null,
          expiresAt:get("expiry") ? new Date(get("expiry")).toISOString() : null,
        },
      });
      if(error) throw error;
      finish();
    },"Delivery charge published.");
  }
  return <form className="record form" onSubmit={submit}>
    <h4>{revision ? "Publish revised charge" : "Publish delivery charge"}</h4>
    <p>India only. Rates apply to one order within the selected quantity band. Confirm every amount before publishing.</p>
    <div className="journey-fields">
      <label>City<input name="city" maxLength={100} defaultValue={revision?.city} /></label>
      <label>State<input name="state" maxLength={100} defaultValue={revision?.state} /></label>
      <label>Indian PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} defaultValue={revision?.pin} /></label>
      <label>Minimum units<input name="minimum" type="number" min={1} max={1000000} required defaultValue={revision?.minimum_quantity ?? 1} /></label>
      <label>Maximum units<input name="maximum" type="number" min={1} max={1000000} required defaultValue={revision?.maximum_quantity ?? 1000000} /></label>
      <label>Delivery fee in paise<input name="fee" type="number" min={0} max={2147483647} required defaultValue={revision?.fee_minor} /></label>
      <label>Tax treatment<select value={tax} onChange={event=>setTax(event.target.value as RateRow["tax_treatment"])}>
        <option value="unknown">Tax not confirmed</option><option value="included">Taxes already included</option>
        <option value="extra">Confirmed extra tax</option>
      </select></label>
      {tax==="extra" && <label>Extra tax in paise<input name="tax" type="number" min={0} max={2147483647} required defaultValue={revision?.tax_minor ?? undefined} /></label>}
      <label>Other mandatory charges in paise<input name="other" type="number" min={0} max={2147483647} defaultValue={revision?.other_minor ?? undefined} /></label>
      <label>Effective time (blank starts now)<input name="effective" type="datetime-local" /></label>
      <label>Expiry (optional)<input name="expiry" type="datetime-local" /></label>
    </div>
    <p>Leave other charges blank if unknown. Enter 0 only if the supplier confirms there are none.</p>
    <div className="actions"><button className="button" disabled={mutation.pending}>Publish confirmed charge</button>
      <button type="button" className="outline" onClick={finish}>Cancel</button></div>
    {mutation.feedback}
  </form>;
}

export function SellerDeliveryRates({offer,method,variant}:{offer:string;method:string;variant:string}){
  const [open,setOpen]=useState(false);
  const [editor,setEditor]=useState<RateRow|null|undefined>(undefined);
  const mutation=useMarketMutation();
  const rates=useQuery({
    queryKey:["market","seller-delivery-rates",offer],enabled:open,
    queryFn:async()=>{
      const {data,error}=await marketClient!.from("sourcing_offer_delivery_rates")
        .select("id,city,state,pin,minimum_quantity,maximum_quantity,fee_minor,tax_treatment,tax_minor,other_minor,effective_at,expires_at")
        .eq("offer_id",offer).is("withdrawn_at",null).order("effective_at",{ascending:false})
        .overrideTypes<RateRow[],{merge:false}>();
      if(error) throw error;
      return data;
    },
  });
  return <details className="record market-stack" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Domestic Delivery Charges · {variant} · {method}</summary>
    {open && <>
      {rates.isPending && <p role="status">Loading delivery charges</p>}
      {rates.isError && <button className="outline" onClick={()=>void rates.refetch()}>Retry delivery charges</button>}
      {rates.data?.length===0 && <p>No delivery charges published for this offer.</p>}
      {rates.data?.map(rate=><div className="record market-stack" key={rate.id}>
        <p>{rate.pin || [rate.city,rate.state].join(", ")} · {rate.minimum_quantity}–{rate.maximum_quantity} units · {formatMinor(rate.fee_minor,"INR")}</p>
        <p>{new Date(rate.effective_at).toLocaleString()} · {rate.expires_at ? "Expires "+new Date(rate.expires_at).toLocaleString() : "No published expiry"}</p>
        <div className="actions">
          <button className="outline" onClick={()=>setEditor(rate)}>Revise charge</button>
          <button className="outline" disabled={mutation.pending} onClick={()=>void mutation.run(async()=>{
            const {error}=await marketClient!.rpc("manage_offer_delivery",{p_offer:offer,p_input:{},p_previous:rate.id,p_withdraw:true});
            if(error) throw error;
            if(editor?.id===rate.id) setEditor(undefined);
          },"Delivery charge withdrawn.")}>Withdraw charge</button>
        </div>
      </div>)}
      {editor===undefined ? <button className="outline" onClick={()=>setEditor(null)}>Add delivery charge</button> :
        <RateEditor key={editor?.id ?? "new"} offer={offer} revision={editor} finish={()=>setEditor(undefined)} />}
      {mutation.feedback}
    </>}
  </details>;
}
