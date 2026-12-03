import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { marketClient } from "./market-foundation";
import { useMarketMutation } from "./market-account";
import { formatMinor } from "./sourcing/catalog";
import { changeEligible, changeStatuses, changeTypes, effectiveAllocations, openChangeStatuses, proposalSchema,
  proposalStale, requestSchema, type ChangeProposal, type ChangeRequest, type ChangeRequestInput, type OrderAmendment } from "./order-change-model";
import type { ProductionUpdate } from "./production-tracker";

export function useOrderChanges(user: string, order?: string) {
  return useQuery({
    queryKey: ["market", "order-changes", user, order],
    enabled: !!order,
    queryFn: async () => {
      const client = marketClient!;
      const [requests, amendments] = await Promise.all([
        client.from("journey_order_change_requests")
          .select("id,requested_by,created_at,change_type,status,proposed_specification,affected_quantity,target_quantity,preferred_ready_date,reason,notes,original,journey_order_change_proposals(id,revision,proposed_by,created_at,affected_quantity,target_quantity,specification,ready_date,cost_delta_minor,currency,charges,impact_notes,production_revision,completed_quantity,order_version,order_status)")
          .eq("order_id", order!).order("created_at", { ascending: false }).overrideTypes<ChangeRequest[], { merge: false }>(),
        client.from("journey_order_amendments")
          .select("id,request_id,proposal_id,version,accepted_at,accepted_by,first_unit,last_unit,effective_quantity,completed_at_acceptance,specification,ready_date,cost_delta_minor,currency")
          .eq("order_id", order!).order("version", { ascending: false }).overrideTypes<OrderAmendment[], { merge: false }>(),
      ]);
      if (requests.error || amendments.error) throw requests.error ?? amendments.error;
      return { requests: requests.data!, amendments: amendments.data! };
    },
    refetchInterval: 12000,
  });
}

async function action(command: string, payload: Record<string, unknown>) {
  const { error } = await marketClient!.rpc("journey_order_change", { command, payload });
  if (error) throw new Error(error.message);
}

const displayDate = (date: string) => new Date(date).toLocaleString();
const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const number = (form: FormData, key: string) => text(form, key) ? Number(text(form, key)) : undefined;
const today = () => new Date().toISOString().slice(0, 10);

type Context = {
  thread: string; side: "buyer" | "seller"; status: string;
  quantity: number; originalQuantity: number; originalSpecification: string; originalReady: string | null;
  currency: string; originalMinor?: number; hasHandoff: boolean; progress?: ProductionUpdate;
  amendments: OrderAmendment[]; requests: ChangeRequest[];
};

export function OrderChangePanel(context: Context) {
  const { side, status, quantity, progress, hasHandoff, originalQuantity, originalSpecification, originalReady, currency, originalMinor, requests, amendments } = context;
  const completed = progress?.completed_quantity ?? 0;
  const remaining = Math.max(0, quantity - completed);
  const eligible = changeEligible(status, completed, quantity, progress?.stage, hasHandoff);
  const open = requests.find(({ status }) => openChangeStatuses.includes(status));
  return <section className="record journey-stack" aria-label="Order changes">
    <h4>Order changes</h4>
    <p>Effective quantity {quantity} · Completed {completed} · Eligible for change {eligible ? remaining : 0} · Committed to handoff {hasHandoff ? quantity : 0}</p>
    <details><summary>Original agreed terms</summary>
      <p>Quantity {originalQuantity} · Original readiness {originalReady ?? "Unrecorded"} · {originalMinor == null ? currency : formatMinor(originalMinor, currency)}</p>
      <p className="journey-message">{originalSpecification || "No written specification."}</p>
    </details>
    {eligible && !open && side === "buyer" && <RequestChange context={context} remaining={remaining} />}
    {side === "buyer" && open?.status === "requested" && <p role="status">Change request sent to the maker. Existing order terms stay in effect until a proposal is accepted.</p>}
    {!eligible && <p>Changes are closed for this order's current production or fulfilment state.</p>}
    {open && <ChangeCard request={open} context={context} eligible={eligible} remaining={remaining} />}
    {requests.some(({ id }) => id !== open?.id) && <details>
      <summary>Order change history</summary>
      <div className="journey-stack">{requests.filter(({ id }) => id !== open?.id).map((request) =>
        <ChangeCard key={request.id} request={request} context={context} eligible={false} remaining={remaining} />)}</div>
    </details>}
    {amendments.length > 0 && <p>Agreed cost adjustment recorded. Payment adjustment has not been processed.</p>}
  </section>;
}

function RequestChange({ context, remaining }: { context: Context; remaining: number }) {
  const mutation = useMarketMutation();
  const [review, setReview] = useState<{ input: ChangeRequestInput; key: string }>();
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = requestSchema.safeParse({
      type: text(form, "type"), affected: number(form, "affected"), target: number(form, "target"), specification: text(form, "specification"),
      readyDate: text(form, "readyDate") || undefined, reason: text(form, "reason"), notes: text(form, "notes"),
    });
    if (!parsed.success) { setError("Check the affected units, dates and reason."); return; }
    setError("");
    setReview({ input: parsed.data, key: crypto.randomUUID() });
  }
  return <details>
    <summary>Request an Order Change</summary>
    <form className="journey-form" onSubmit={submit} onChange={() => setReview(undefined)}>
      <label>Change type<select name="type">{Object.entries(changeTypes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <ChangeTerms remaining={remaining} />
      <label>Reason for change<textarea name="reason" rows={2} required minLength={3} maxLength={1000} /></label>
      <label>Additional notes<textarea name="notes" rows={2} maxLength={1000} /></label>
      <button className="outline" disabled={mutation.pending}>Review Change Request</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {review && <section className="record journey-stack" aria-label="Review change request">
      <h5>Review Change Request</h5>
      <div className="market-grid">
        <div><strong>Original terms</strong><p className="journey-message">{context.originalSpecification || "No written specification."}</p>
          <p>{context.originalQuantity} units · {context.originalReady ?? "Readiness unrecorded"}</p></div>
        <div><strong>Proposed change</strong><p className="journey-message">{review.input.specification || "Keep effective specifications."}</p>
          <p>{review.input.affected} unfinished units{review.input.target && " · New total " + review.input.target}{review.input.readyDate && " · Ready " + review.input.readyDate}</p>
          <p className="journey-message">{review.input.reason}</p></div>
      </div>
      <button className="button" disabled={mutation.pending} onClick={() => void mutation.run(
        () => action("request", { ...review.input, thread: context.thread, requestKey: review.key }),
        "Change request sent to the maker. Existing order terms stay in effect until a proposal is accepted.",
      )}>Send Change Request</button>
    </section>}
    {mutation.feedback}
  </details>;
}

function ChangeTerms({ remaining, request, proposal = false }: { remaining: number; request?: ChangeRequest; proposal?: boolean }) {
  const maximum = request ? Math.min(remaining, request.affected_quantity) : remaining;
  return <>
    <div className="journey-fields">
      <label>Affected unfinished units<input type="number" name="affected" min={1} max={maximum} step={1} defaultValue={maximum} required /></label>
      {(!proposal || request?.target_quantity != null) && <label>New total quantity<input type="number" name="target" min={1} max={1000000} step={1} defaultValue={request?.target_quantity ?? undefined} /></label>}
      <label>{proposal ? "Revised ready date" : "Preferred ready date"}<input type="date" name="readyDate" min={today()} required={proposal} defaultValue={request?.preferred_ready_date ?? undefined} /></label>
    </div>
    <label>{proposal ? "Maker specification" : "Proposed specification"}<textarea name="specification" rows={3} maxLength={3000} defaultValue={request?.proposed_specification} /></label>
    <p>Changes apply to the next unfinished units in production sequence. A total quantity change covers all unfinished units and requires their full specification.</p>
  </>;
}

function ChangeCard({ request, context, eligible, remaining }: { request: ChangeRequest; context: Context; eligible: boolean; remaining: number }) {
  const mutation = useMarketMutation();
  const cache = useQueryClient();
  const [accepting, setAccepting] = useState<ChangeProposal>();
  const [acceptKey] = useState(() => crypto.randomUUID());
  const [noteKey, setNoteKey] = useState(() => crypto.randomUUID());
  const [proposalKey, setProposalKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const proposals = [...request.journey_order_change_proposals].sort((a, b) => b.revision - a.revision);
  const latest = proposals[0];
  const agreement = context.amendments.find(({ request_id }) => request_id === request.id);
  const stale = latest && proposalStale(latest, context.progress?.revision ?? 0, context.amendments[0]?.version ?? 0, context.status, today());
  function run(command: string, fields: Record<string, unknown>, message: string) {
    void mutation.run(async () => {
      try {
        await action(command, { ...fields, thread: context.thread, request: request.id });
        setNoteKey(crypto.randomUUID());
        setProposalKey(crypto.randomUUID());
        setAccepting(undefined);
      } catch (cause) {
        await cache.invalidateQueries({ queryKey: ["market"] });
        throw cause;
      }
    }, message);
  }
  function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = proposalSchema.safeParse({
      affected: number(form, "affected"), target: number(form, "target"), specification: text(form, "specification"),
      readyDate: text(form, "readyDate"), delta: number(form, "delta"), charges: text(form, "charges"), notes: text(form, "notes"),
    });
    if (!parsed.success) { setError("Enter complete impact notes, cost and date details."); return; }
    setError("");
    run("propose", {
      ...parsed.data, requestKey: proposalKey, expectedProduction: context.progress?.revision ?? 0,
      expectedOrderVersion: context.amendments[0]?.version ?? 0, expectedOrderStatus: context.status,
    }, "Maker proposal sent for buyer review.");
  }
  return <article className="record journey-stack">
    <h5>{changeTypes[request.change_type]} · {changeStatuses[request.status]}</h5>
    <p className="journey-message">Request {request.id} · Buyer account {request.requested_by} · {displayDate(request.created_at)}</p>
    <p>{request.affected_quantity} requested units · {request.original.completedQuantity} completed at request · {request.original.effectiveQuantity} agreed at request
      {request.target_quantity && " · Proposed total " + request.target_quantity}</p>
    {(request.preferred_ready_date || request.original.readyDate) && <p>Ready at request {request.original.readyDate ?? "Unrecorded"}{request.preferred_ready_date && " · Requested ready " + request.preferred_ready_date}</p>}
    {request.proposed_specification && <p className="journey-message">{request.proposed_specification}</p>}
    <p className="journey-message">Reason: {request.reason}{request.notes && "\n" + request.notes}</p>
    {latest && <ProposalDetails proposal={latest} />}
    {proposals.length > 1 && <details><summary>Superseded proposals</summary>
      {proposals.slice(1).map((proposal) => <ProposalDetails key={proposal.id} proposal={proposal} />)}
    </details>}
    {agreement && <div className="record journey-stack">
      <p className="journey-message">Amendment {agreement.version} · Accepted by {agreement.accepted_by} · {displayDate(agreement.accepted_at)}</p>
      <p>{agreement.last_unit >= agreement.first_unit ? "Logical units " + agreement.first_unit + "–" + agreement.last_unit : "Unfinished units removed"} · Effective total {agreement.effective_quantity} · {agreement.completed_at_acceptance} completed before acceptance</p>
      <p>Revised ready {agreement.ready_date} · Agreed cost difference {formatMinor(agreement.cost_delta_minor, agreement.currency)}</p>
    </div>}
    {eligible && stale && <p role="status">Production, dates or order status changed. Ask the maker for a revised proposal.</p>}
    {eligible && context.side === "seller" && <details>
      <summary>{latest ? "Revise Maker Proposal" : "Review Impact"}</summary>
      <form className="journey-form" key={latest?.id ?? request.id} onSubmit={propose}>
        <ChangeTerms remaining={remaining} request={request} proposal />
        <label>Cost difference in minor units ({context.currency})<input type="number" name="delta" min={-999999999999} max={999999999999} step={1} required defaultValue={latest?.cost_delta_minor} /></label>
        <label>Tax and freight treatment<select name="charges" defaultValue={latest?.charges ?? "pending"}><option value="pending">Pending separate assessment</option><option value="included">Included in cost difference</option></select></label>
        <label>Impact and feasibility notes<textarea name="notes" required minLength={3} maxLength={1000} defaultValue={latest?.impact_notes} /></label>
        <button className="button" disabled={mutation.pending}>Send Change Proposal</button>
      </form>
    </details>}
    {eligible && context.side === "buyer" && latest && request.status === "proposal_received" && !stale && <>
      <button className="outline" onClick={() => setAccepting(latest)}>Review Maker Proposal</button>
      {accepting?.id === latest.id && <section className="record journey-stack" aria-label="Confirm change proposal">
        <p>Accept revision {latest.revision} for {latest.affected_quantity} unfinished units. This records the agreement and cost difference.</p>
        <div className="market-grid">
          <div className="record journey-stack">
            <strong>Original order</strong>
            <p className="journey-message">{context.originalSpecification || "No written specification."}</p>
            <p>{context.originalQuantity} units · Ready {context.originalReady ?? "Unrecorded"}</p>
            {context.originalMinor != null && <p>Original quoted amount {formatMinor(context.originalMinor, context.currency)}</p>}
          </div>
          <ProposalDetails proposal={latest} />
        </div>
        <div className="actions">
          <button className="button" disabled={mutation.pending} onClick={() => run("accept", { proposal: latest.id, revision: latest.revision, requestKey: acceptKey }, "Proposal accepted. Order amendment applied.")}>Accept Proposal</button>
          <button className="outline" onClick={() => setAccepting(undefined)}>Back to Proposal</button>
        </div>
      </section>}
    </>}
    {eligible && <form className="journey-form" onSubmit={(event) => {
      event.preventDefault();
      const command = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "decline" ? "decline" : "clarify";
      run(command, { requestKey: noteKey, reason: text(new FormData(event.currentTarget), "reason"), proposal: latest?.id },
        command === "decline" ? "Change declined." : "Clarification sent in the order conversation.");
    }}>
      <label>Clarification or decline reason<textarea name="reason" autoComplete="off" required minLength={3} maxLength={1000} rows={2} /></label>
      <div className="actions">
        <button className="outline" disabled={mutation.pending}>Ask for Clarification</button>
        {(context.side === "seller" || (latest && request.status === "proposal_received")) && <button className="outline" value="decline" disabled={mutation.pending}>{context.side === "seller" ? "Decline Request" : "Decline Proposal"}</button>}
      </div>
    </form>}
    {error && <p role="alert">{error}</p>}
    {mutation.feedback}
  </article>;
}

function ProposalDetails({ proposal }: { proposal: ChangeProposal }) {
  return <div className="record journey-stack">
    <strong>Proposal revision {proposal.revision} · {proposal.affected_quantity} affected units</strong>
    <p className="journey-message">Maker account {proposal.proposed_by} · {displayDate(proposal.created_at)}</p>
    <p>{proposal.target_quantity != null && "New total " + proposal.target_quantity + " · "}Ready {proposal.ready_date} · {formatMinor(proposal.cost_delta_minor, proposal.currency)}</p>
    <p>{proposal.charges === "included" ? "Tax and freight included in this difference." : "Tax and freight pending separate assessment."}</p>
    <p className="journey-message">{proposal.specification || "Keep effective specifications."}</p>
    <p className="journey-message">{proposal.impact_notes}</p>
  </div>;
}

export function ProductionAllocations({ originalQuantity, specification, readyDate, completed, amendments }: {
  originalQuantity: number; specification: string; readyDate: string | null; completed: number; amendments: OrderAmendment[];
}) {
  return <section className="record journey-stack" aria-label="Effective specification allocations">
    <h5>Effective specification allocations</h5>
    <p>These logical ranges follow cumulative production progress. They describe the agreed production sequence.</p>
    {effectiveAllocations(originalQuantity, specification, readyDate, amendments).map((item) => <article className="record journey-stack" key={item.first}>
      <strong>Units {item.first}–{item.last} · {item.specificationVersion ? "Amendment " + item.specificationVersion : "Original specification"}</strong>
      <p>{item.last - item.first + 1} allocated · {Math.max(0, Math.min(completed, item.last) - item.first + 1)} completed</p>
      <p className="journey-message">{item.specification || "No written specification."}</p>
      <p>Ready {item.readyDate ?? "Unrecorded"}{item.scheduleVersion > 0 && " · Schedule amendment " + item.scheduleVersion}</p>
    </article>)}
  </section>;
}
