import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { marketClient } from "./market-foundation";
import { calendarDate, daysLate } from "./fulfilment-calendar";
import { deliveryPlanHref, deliveryQuantity, summarizeDelivery, type DeliveryPlan, type DeliveryRow } from "./delivery-forecast";
import { orderActionHref } from "./order-attention";
import { useMarketSession } from "./market-account";

export type DeliveryAlert = {order:string; title:string; quantity:number; deadline:string};
type AlertEvent = {id:number; delivery_risk:DeliveryAlert};

export function DeliveryRiskNotifications() {
  const user = useMarketSession()?.user.id;
  const alerts = useQuery({
    queryKey:["market","delivery-deadline-alerts",user],
    enabled:!!marketClient && !!user,
    refetchInterval:15000,
    queryFn:async ({signal}) => {
      const {data,error} = await marketClient!.from("journey_events").select("id,delivery_risk")
        .eq("recipient_side","buyer").eq("kind","Delivery deadline risk").order("id",{ascending:false}).limit(40).abortSignal(signal);
      if (error) throw error;
      return data as unknown as AlertEvent[];
    },
  });
  if (!user || !alerts.data?.length) return null;
  return <section aria-label="Delivery deadline alerts" className="market-stack">
    <h2>Delivery deadline alerts</h2>
    {alerts.data.map(({id,delivery_risk:alert})=><article className="record" key={id}>
      <Link to={deliveryPlanHref+"&order="+alert.order}>Delivery deadline risk · {alert.title}</Link>
      <p>{alert.quantity} units may miss your deadline of {alert.deadline}.</p>
    </article>)}
  </section>;
}

const filters = {active:"All active",risk:"Deadline risk",unknown:"Date unconfirmed",onTrack:"On track",completed:"Completed"} as const;
const sources: Record<string,string> = {
  handoff_estimate:"Recorded handoff estimate", approved_shipping_plan:"Estimated from approved dispatch and transit time",
  ready_plus_transit:"Planning estimate from ready date and quoted transit",
  pickup_window:"Agreed pickup window",replacement_estimate:"Accepted replacement estimate",
};
const localTime = (value: string) => new Date(value).toLocaleString();

async function loadPlans(signal: AbortSignal, onlyOrder: string | null) {
  const orders: DeliveryPlan[] = [];
  let after: string | null = null;
  for (;;) {
    const {data,error} = await marketClient!.rpc("buyer_delivery_plans",{after_order:after,only_order:onlyOrder}).abortSignal(signal);
    if (error) throw error;
    const page = (data ?? []) as unknown as DeliveryPlan[];
    orders.push(...page);
    if (page.length<40) return orders;
    after=page[page.length-1].id;
  }
}

function DeliveryObligation({row,deadline,history}: {row: DeliveryRow; deadline: string | null; history: boolean}) {
  const late = deadline && row.eta ? daysLate(deadline,row.eta) : 0;
  const dateLabel = row.method==="pickup" ? "Pickup date not confirmed" :
    row.state==="Shortage" ? "Replacement delivery date not confirmed" : "Delivery date not confirmed";
  return <article className="record market-stack">
    <header><h4>{row.label}</h4><span className="order-status">{row.state}</span></header>
    <p>{deliveryQuantity(row)} units{row.ready && " · Ready date " + row.ready}</p>
    {row.risk==="received" ? row.receipt && <p>Latest receipt recorded {localTime(row.receipt)}</p> : <>
      {row.pickup_start && row.pickup_end ? <p>Pickup {localTime(row.pickup_start)} – {localTime(row.pickup_end)}</p> :
        row.eta ? <p>{row.method==="pickup" ? "Expected collection " : "Estimated arrival "}{row.eta}</p> : <p>{dateLabel}</p>}
      {row.location && <p>Pickup location {row.location}</p>}
      {row.eta && sources[row.source] && <p>{sources[row.source]}</p>}
      {!history && row.risk==="risk" && <p><strong>{row.method==="pickup" ? "Pickup may miss your deadline" :
        `May arrive ${late} ${late===1 ? "day" : "days"} after deadline`}</strong></p>}
      {!history && row.risk==="on_track" && <p>{row.method==="pickup" ? "Pickup planned by deadline" : "Estimated to arrive by deadline"}</p>}
    </>}
  </article>;
}

export function BuyerDeliveryPlan({user}: {user:string}) {
  const [params] = useSearchParams();
  const requested = params.get("order");
  const onlyOrder = requested && /^[0-9a-f-]{36}$/i.test(requested) ? requested : null;
  const [filter,setFilter] = useState<keyof typeof filters>("active");
  const query = useQuery({
    queryKey:["market","buyer-delivery-plans",user,onlyOrder],
    queryFn:({signal})=>loadPlans(signal,onlyOrder), refetchInterval:15000,
  });
  const now = calendarDate(new Date(),Intl.DateTimeFormat().resolvedOptions().timeZone);
  const results = (query.data ?? []).map((plan)=>({plan,...summarizeDelivery(plan,now)})).sort((a,b)=>
    Number(!!b.atRisk||b.overdue)-Number(!!a.atRisk||a.overdue) ||
    Number(b.unknown&&!!b.plan.deadline)-Number(a.unknown&&!!a.plan.deadline) ||
    (a.plan.deadline??"9999").localeCompare(b.plan.deadline??"9999") || a.plan.id.localeCompare(b.plan.id));
  const matches = results.filter((row)=>onlyOrder || (filter==="completed" ? !row.active :
    row.active && (filter==="active" || (filter==="risk" && (!!row.atRisk || row.overdue)) ||
    (filter==="unknown" && row.unknown) || (filter==="onTrack" && row.onTrack))));
  const active=results.filter((row)=>row.active);
  return <section className="market-stack" aria-label="Buyer delivery plan">
    {query.isPending && <p role="status">Loading delivery plans</p>}
    {query.isError && <div role="alert"><p>Delivery plans could not be loaded.</p>
      <button type="button" className="outline" onClick={()=>void query.refetch()}>Retry delivery plans</button></div>}
    {query.isSuccess && <>
      {onlyOrder ? <Link to={deliveryPlanHref}>View all delivery plans</Link> : <>
        <dl className="calendar-entries workload-summary">
          {[["Active orders",active.length],["Deadline risk",active.filter((row)=>row.atRisk||row.overdue).length],
            ["Unconfirmed dates",active.filter((row)=>row.unknown).length],
            ["Upcoming batches",active.reduce((sum,{plan})=>sum+new Set(plan.rows.filter((row)=>row.label.startsWith("Batch ")&&row.risk!=="received").map((row)=>row.label.replace(" replacement",""))).size,0)]]
            .map(([label,count])=><div className="record" key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
        </dl>
        <label>Delivery status<select value={filter} onChange={(event)=>setFilter(event.target.value as keyof typeof filters)}>
          {Object.entries(filters).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
      </>}
      {!matches.length && <p>{onlyOrder ? "This delivery plan is unavailable." : "No delivery plans match this filter."}</p>}
      {matches.map(({plan,received,outstanding,atRisk,overdue,active})=><article className="record market-stack" key={plan.id}>
        <header><h2>{plan.title}</h2><p>Order {plan.id.slice(0,8)}{plan.maker && " · "+plan.maker}</p></header>
        <p>{plan.deadline ? "Buyer deadline "+plan.deadline : "Buyer deadline not set"} · {plan.method==="pickup" ? "Pickup" : "Shipping"}</p>
        <p>{plan.quantity} ordered · {received} received · {outstanding} outstanding</p>
        {active && <p>{plan.rows.filter((row)=>row.state==="Dispatched").reduce((sum,row)=>sum+deliveryQuantity(row),0)} dispatched and outstanding
          {" · "}{plan.rows.filter((row)=>row.state==="Planned").reduce((sum,row)=>sum+deliveryQuantity(row),0)} awaiting packing or handoff</p>}
        {atRisk>0 && <p><strong>{atRisk} outstanding units at deadline risk</strong></p>}
        {overdue && <p>Buyer deadline passed. Receipt is still unconfirmed for outstanding units.</p>}
        {!active && <p>Completed order</p>}
        <div className="calendar-entries">{plan.rows.map((row)=><DeliveryObligation key={row.first_unit+":"+row.last_unit}
          row={row} deadline={plan.deadline} history={!active} />)}</div>
        <Link to={orderActionHref("buyer",plan.thread)}>View order</Link>
      </article>)}
    </>}
  </section>;
}
