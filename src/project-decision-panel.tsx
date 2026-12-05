import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { requestedSample } from "./craft-brief";
import { marketClient } from "./market-foundation";
import { useMarketMutation } from "./market-account";
import { decisionInput, projectQuoteTerms, quoteAvailability, type Decision, type DecisionMaker, type DecisionQuote, type DecisionRequirement } from "./project-quote-decision";
import { productionStages, type ProductionUpdate } from "./production-tracker";
import { SampleDetails, sampleStatus, type JourneySample } from "./sample-handoff";
import { batchProgress, useDeliveryBatches } from "./batch-delivery";
import { formatMinor } from "./sourcing/catalog";

const quoteFields = "id,thread_id,revision,currency,unit_minor,moq,tiers,shipping_minor,tax_minor,duties_minor,other_minor,production_days,proposed_ready_date,transit_days,delivery_supported,method,custom_terms,expires_at,brief_revision_id";
const decisionFields = "project_name,thread_id,quote_id,quote_revision,private_reason,updated_at,confirmed_at,requirement";
type StoredDecision = Decision & { requirement: DecisionRequirement };

export const projectConversation = (project: string, thread: string, step?: string) =>
  "/account/journey?" + new URLSearchParams({ thread, project, ...(step && { step }) });

export function ProjectDecisionPanel({ user, project, name, makers, requirement, pick, currentBrief }: {
  user: string; project: string; name: string; makers: DecisionMaker[]; requirement: DecisionRequirement; pick?: string | null; currentBrief?: string;
}) {
  const decision = useQuery({
    queryKey: ["market", "project-decision", user, requirement.id],
    queryFn: async () => {
      const { data, error } = await marketClient!.from("journey_project_decisions").select(decisionFields)
        .eq("rfq_id", requirement.id).eq("buyer_id", user).maybeSingle().overrideTypes<StoredDecision, { merge: false }>();
      if (error) throw error;
      return data;
    },
  });
  const ids = [...new Set(makers.flatMap(({ latest_quote }) => latest_quote ? [latest_quote] : [])
    .concat(decision.data ? [decision.data.quote_id] : []))].sort();
  const quotes = useQuery({
    queryKey: ["market", "project-decision-quotes", user, ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await marketClient!.from("journey_quote_revisions").select(quoteFields)
        .in("id", ids).overrideTypes<DecisionQuote[], { merge: false }>();
      if (error) throw error;
      return data;
    },
  });
  return <section className="record market-stack" aria-label="Maker Decision">
    <h3>Maker Decision</h3>
    <p>Compare offers, record why a maker fits your project, and confirm when you're ready.</p>
    {(decision.isPending || (ids.length > 0 && quotes.isPending)) && <p role="status">Loading maker decision</p>}
    {(decision.isError || quotes.isError) && <button className="outline" onClick={() => {
      void decision.refetch();
      if (ids.length) void quotes.refetch();
    }}>Retry maker decision</button>}
    {decision.isSuccess && (!ids.length || quotes.isSuccess) && <DecisionEditor
      key={pick ?? "project"} project={project} name={name} makers={makers} requirement={requirement}
      decision={decision.data} quotes={quotes.data ?? []} pick={pick} user={user} currentBrief={currentBrief} />}
  </section>;
}

function DecisionEditor({ user, project, name, makers, requirement, decision, quotes, pick, currentBrief }: {
  user: string; project: string; name: string; makers: DecisionMaker[]; requirement: DecisionRequirement;
  decision: StoredDecision | null; quotes: DecisionQuote[]; pick?: string | null; currentBrief?: string;
}) {
  const mutation = useMarketMutation();
  const cache = useQueryClient();
  const [choice, setChoice] = useState(() => quotes.some(({ id }) => id === pick) ? pick! : "");
  const [reason, setReason] = useState<string>();
  const [review, setReview] = useState(false);
  const [error, setError] = useState("");
  const now = Date.now();
  const saved = quotes.find(({ id }) => id === decision?.quote_id);
  const savedMaker = makers.find(({ id }) => id === decision?.thread_id);
  const active = !!decision?.confirmed_at && savedMaker?.selected_quote === decision.quote_id;
  const selected = quotes.find(({ id }) => id === (choice || decision?.quote_id));
  const maker = makers.find(({ id }) => id === selected?.thread_id);
  const available = selected && maker && quoteAvailability(maker, selected, now, currentBrief) === "Current and available";
  const savedStatus = saved && savedMaker ? quoteAvailability(savedMaker, saved, now, currentBrief) : undefined;
  const changed = decision && (["quantity", "unit", "destination", "deadline", "specifications", "custom", "title"] as const)
    .some((key) => decision.requirement[key] !== requirement[key]);
  const latest = quotes.find(({ id }) => id === savedMaker?.latest_quote);
  const existingOrder = makers.find(({ journey_orders }) => journey_orders);
  const originalReason = decision?.private_reason ?? "";
  const note = reason ?? originalReason;
  const ready = available && !existingOrder && !active && !changed && decision?.quote_id === selected?.id && note.trim() === originalReason;

  function act(command: "save" | "confirm") {
    if (!available || !selected || !maker) return;
    const parsed = decisionInput.safeParse({ project, thread: maker.id, quote: selected.id, revision: selected.revision, name, reason: note });
    if (!parsed.success) { setError("Check the quotation and keep the reason within 1,000 characters."); return; }
    setError("");
    if (command === "confirm") setReview(false);
    const payload = command === "save" ? parsed.data : { project, thread: maker.id, quote: selected.id, revision: selected.revision };
    void mutation.run(async () => {
      const { error } = await marketClient!.rpc("project_quote_decision", { command, payload });
      if (error) {
        await cache.invalidateQueries({ queryKey: ["market"] });
        throw new Error(error.message);
      }
      setChoice("");
      setReason(undefined);
    }, command === "save"
      ? "Decision draft saved privately. The supplier has not been notified."
      : "Preferred quote confirmed. Waiting for supplier confirmation of terms.");
  }

  return <>
    <ol className="market-stack" aria-label="Project decision progress">
      <li>{quotes.length ? "Quotes received" : "Waiting for maker quotes"}</li>
      {decision && <li>Decision draft saved privately</li>}
      {decision?.confirmed_at && <li>Preferred quote confirmed · revision {decision.quote_revision}</li>}
      {existingOrder && <li>Order created</li>}
    </ol>
    {saved && savedMaker && <p><strong>{savedMaker.sourcing_businesses?.name ?? "Preferred maker"}</strong> · Revision {saved.revision} · {savedStatus}</p>}
    {changed && <p role="status">Requirement changed. Save a fresh decision using the current requirement.</p>}
    {saved && latest && saved.id !== latest.id && <section className="record market-stack" aria-label="Quote revision changes">
      <h4>Quote changed · review required</h4>
      <div className="market-grid">
        <QuoteTerms quote={saved} requirement={requirement} compareTo={latest} />
        <QuoteTerms quote={latest} requirement={requirement} compareTo={saved} />
      </div>
      {savedMaker && quoteAvailability(savedMaker, latest, now, currentBrief) === "Current and available" && <button type="button" className="outline"
        onClick={() => { setChoice(latest.id); setReview(false); }}>Review Latest Quote</button>}
    </section>}
    {!active && existingOrder && <p>This requirement already has an order. <Link to={projectConversation(project, existingOrder.id, "order")}>View Order</Link></p>}
    {!active && !existingOrder && makers.some(({ latest_quote }) => latest_quote) && <>
      <label>Choose Preferred Maker
        <select aria-label="Choose Preferred Maker" value={selected?.id ?? ""} disabled={mutation.pending}
          onChange={(event) => { setChoice(event.target.value); setReview(false); }}>
          <option value="" disabled>Choose a maker and revision</option>
          {makers.map((item) => {
            const quote = quotes.find(({ id }) => id === item.latest_quote);
            if (!quote) return null;
            const state = quoteAvailability(item, quote, now, currentBrief);
            return <option key={quote.id} value={quote.id} disabled={state !== "Current and available"}>{item.sourcing_businesses?.name ?? "Maker"} · Revision {quote.revision} · {state}</option>;
          })}
          {saved && savedMaker?.latest_quote !== saved.id && <option value={saved.id} disabled>Saved revision {saved.revision} · {savedStatus}</option>}
        </select>
      </label>
      {selected && maker && <div className="record market-stack">
        <p>Supplier ID {maker.business_id} · Thread {maker.id} · Quote {selected.id}</p>
        <QuoteTerms quote={selected} requirement={requirement} />
      </div>}
      <label>Why are you choosing this maker?
        <textarea maxLength={1000} value={note} rows={3} disabled={mutation.pending}
          onChange={(event) => { setReason(event.target.value); setReview(false); }} />
      </label>
      <div className="actions">
        <button type="button" className="outline" disabled={!available || mutation.pending} onClick={() => { setReview(false); act("save"); }}>Save Decision Draft</button>
        {ready && <button type="button" className="outline" disabled={mutation.pending} onClick={() => setReview(true)}>Review Preferred Quote</button>}
      </div>
    </>}
    {review && ready && selected && maker && <section className="record market-stack" aria-label="Confirm Preferred Maker">
      <h4>Confirm Preferred Maker</h4>
      <p>{name} · {maker.sourcing_businesses?.name} · {requirement.quantity} {requirement.unit} · {requirement.destination}{requirement.deadline && " · " + requirement.deadline}</p>
      <QuoteTerms quote={selected} requirement={requirement} />
      <button type="button" className="button" disabled={mutation.pending} onClick={() => act("confirm")}>Confirm Preferred Quote</button>
    </section>}
    {error && <p role="alert">{error}</p>}
    {mutation.feedback}
    {active && saved && savedMaker && <>
      <p>Private reason: {originalReason || "None recorded."}</p>
      <QuoteTerms quote={saved} requirement={requirement} />
      <ProjectHandoff user={user} project={project} maker={savedMaker} quote={saved} requirement={requirement} />
    </>}
  </>;
}

function QuoteTerms({ quote, requirement, compareTo }: { quote: DecisionQuote; requirement: DecisionRequirement; compareTo?: DecisionQuote }) {
  function rows(item: DecisionQuote) {
    const { sample, cost } = projectQuoteTerms(item, requirement, new Date());
    const money = (value: number | null | undefined) => value == null ? "Pending" : formatMinor(value, item.currency);
    return [
      ["Currency", item.currency], ["Quoted unit price", money(item.unit_minor)], ["Applied unit price", money(cost.unit)],
      ["Quantity tiers", item.tiers.map(({ quantity, minor }) => quantity + "+ " + money(minor)).join(", ") || "None quoted"],
      ["Minimum order", item.moq + (requirement.quantity < item.moq ? " · Above requested quantity" : " · Fits requested quantity")],
      ["Item subtotal", money(cost.subtotal)], ["Shipping", money(item.shipping_minor)], ["Tax", money(item.tax_minor)],
      ["Duties", money(item.duties_minor)], ["Other charges", money(item.other_minor)], ["Total", money(cost.total)],
      ["Production", item.production_days + " days"],
      ["Proposed ready date", item.proposed_ready_date ?? "Unspecified"],
      ["Delivery", item.delivery_supported ? (item.method === "pickup" ? "Pickup" : item.transit_days === null ? "Transit estimate pending" : item.transit_days + " transit days") : "Destination unsupported"],
      ["Estimated timeline", cost.estimate === undefined ? "Unknown" : cost.estimate + " days · " + cost.timeline],
      ["Sample terms", sample.cost ? money(Number(sample.cost)) + " · " + sample.lead + " days · " + sample.delivery : "None quoted"],
      ["Custom terms", sample.notes || "None quoted"], ["Valid until", new Date(item.expires_at).toLocaleString()],
    ];
  }
  const previous = compareTo && new Map(rows(compareTo) as [string, string][]);
  return <div className="market-stack">
    <h4>Quote revision {quote.revision}</h4>
    <dl>{rows(quote).map(([label, value]) => <div key={label}>
      <dt>{label}{previous && previous.get(label) !== value && " · Changed"}</dt><dd>{value}</dd>
    </div>)}</dl>
  </div>;
}

type ProjectOrder = {
  id: string; status: string; original_ready_date: string | null;
  terms: { requirement: { quantity: number; unit: string }; quote: { currency: string; method: "shipping" | "pickup" }; approvedSample?: JourneySample };
  journey_production_updates: Pick<ProductionUpdate, "revision" | "stage" | "completed_quantity" | "ready_date">[];
  journey_order_amendments: { version: number; effective_quantity: number }[];
  journey_order_handoffs: { received_quantity: number | null; estimated_delivery: string | null; journey_order_replacements: { quantity: number; expected_date: string; received_quantity: number | null }[] } | null;
};

function ProjectHandoff({ user, project, maker, quote, requirement }: { user: string; project: string; maker: DecisionMaker; quote: DecisionQuote; requirement: DecisionRequirement }) {
  const progress = useQuery({
    queryKey: ["market", "project-handoff", user, maker.id, quote.id],
    refetchInterval: 10000,
    queryFn: async () => {
      const client = marketClient!;
      const [order, sample] = await Promise.all([
        client.from("journey_orders").select("id,status,original_ready_date,terms,journey_production_updates(revision,stage,completed_quantity,ready_date),journey_order_handoffs(received_quantity,estimated_delivery,journey_order_replacements(quantity,expected_date,received_quantity)),journey_order_amendments(version,effective_quantity)")
          .eq("thread_id", maker.id).eq("quote_id", quote.id).maybeSingle().overrideTypes<ProjectOrder, { merge: false }>(),
        client.from("journey_samples").select("id,quote_revision,quantity,cost_minor,currency,lead_days,delivery,status,feedback")
          .eq("thread_id", maker.id).eq("quote_id", quote.id).maybeSingle().overrideTypes<JourneySample, { merge: false }>(),
      ]);
      if (order.error || sample.error) throw order.error ?? sample.error;
      return { order: order.data, sample: sample.data };
    },
  });
  const order = progress.data?.order;
  const batches = useDeliveryBatches(user, order?.id);
  const sample = progress.data?.sample;
  const latest = order?.journey_production_updates.reduce<ProjectOrder["journey_production_updates"][number] | undefined>(
    (current, update) => !current || update.revision > current.revision ? update : current, undefined);
  const delivery = order?.journey_order_handoffs;
  const amendment = order?.journey_order_amendments.reduce<ProjectOrder["journey_order_amendments"][number] | undefined>(
    (current, item) => !current || item.version > current.version ? item : current, undefined);
  const effectiveQuantity = amendment?.effective_quantity ?? order?.terms.requirement.quantity;
  const batchSummary = batches.data?.length && effectiveQuantity !== undefined
    ? batchProgress(batches.data, effectiveQuantity, latest?.completed_quantity ?? 0) : undefined;
  const replacements = delivery?.journey_order_replacements ?? [];
  const received = delivery?.received_quantity == null ? undefined
    : delivery.received_quantity + replacements.reduce((sum, item) => sum + (item.received_quantity ?? 0), 0);
  const confirmed = maker.confirmed_quote === quote.id;
  const required = !!requestedSample(requirement.specifications);
  const valid = quoteAvailability(maker, quote, Date.now()) === "Current and available";
  const sampleTerms = projectQuoteTerms(quote, requirement, new Date()).sample;
  const href = (step?: string) => projectConversation(project, maker.id, step);
  return <section className="record market-stack" aria-label="Selected Maker & Order Progress">
    <h4>Selected Maker &amp; Order Progress</h4>
    <p>{maker.sourcing_businesses?.name ?? "Selected maker"} · Quote revision {quote.revision}</p>
    {progress.isPending && <p role="status">Loading sample and order progress</p>}
    {progress.isError && <button type="button" className="outline" onClick={() => void progress.refetch()}>Retry tracking</button>}
    {sample && <><p>Sample · {sample.status === "approved" ? "Approved by buyer" : sampleStatus[sample.status]}</p><SampleDetails sample={sample} /></>}
    {order && <>
      <p>Order {order.id} · {order.status} · {effectiveQuantity} {order.terms.requirement.unit} · {order.terms.quote.currency}</p>
      {amendment && <p>Amendment {amendment.version} recorded · Original quantity {order.terms.requirement.quantity}</p>}
      {latest && <p>{productionStages[latest.stage]} · {latest.completed_quantity} complete</p>}
      {(latest?.ready_date || order.original_ready_date) && <p>Expected readiness {latest?.ready_date ?? order.original_ready_date}</p>}
      <p>{order.terms.quote.method === "pickup" ? "Pickup" : "Shipping"} · {delivery ? "Handoff recorded" : "Delivery pending"}{delivery?.estimated_delivery && " · " + delivery.estimated_delivery}</p>
      {batchSummary && <p>Partial delivery · {batchSummary.handedOff} handed off · {batchSummary.received} received · {batchSummary.openShortage} open shortage · {batchSummary.awaitingProduction} awaiting production</p>}
      {order.terms.approvedSample && !sample && <SampleDetails sample={order.terms.approvedSample} />}
      {received !== undefined && <p>Received {received} of {effectiveQuantity}{effectiveQuantity !== undefined && received < effectiveQuantity && " · Shortage outstanding"}</p>}
      {replacements.filter(({ received_quantity }) => received_quantity === null).map((item) =>
        <p key={item.expected_date + item.quantity}>Replacement proposed · {item.quantity} · expected {item.expected_date}</p>)}
    </>}
    {progress.isSuccess && !order && (!confirmed
      ? <p>Waiting for supplier confirmation.</p>
      : required && sample?.status !== "approved" && <p>Approve the sample before creating the bulk order.</p>)}
    {progress.isSuccess && required && !sample && !order && !sampleTerms.cost && <p>Ask the maker to quote sample terms.</p>}
    <div className="actions">
      {sample ? <Link to={href("sample")}>View Sample</Link>
        : progress.isSuccess && valid && required && sampleTerms.cost && !order && <Link to={href("sample")}>Request Sample</Link>}
      {progress.isSuccess && valid && confirmed && (!required || sample?.status === "approved") && !order && <Link className="button" to={href("order")}>Continue to Order</Link>}
      {order && <><Link to={href("order")}>View Order</Link><Link to={href("production")}>Track Production</Link><Link to={href("delivery")}>View Delivery</Link></>}
      <Link to={href()}>Open Supplier Conversation</Link>
    </div>
  </section>;
}
