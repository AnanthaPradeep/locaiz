import { useRef, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMarketMutation } from "./market-account";
import { marketClient } from "./market-foundation";
import { effectiveAllocations } from "./order-change-model";
import { OrderFulfilmentSummary, OrderNextAction } from "./order-detail";

type Command = "pack" | "proposal" | "approve" | "decline" | "handoff" | "receipt" |
  "replacement" | "accept_replacement" | "replacement_receipt" | "unresolved";

type BatchEvent = {
  id: string;
  reference_id?: string | null;
  sequence: number;
  kind: Exclude<Command, "pack">;
  created_at: string;
  details: Record<string, string | number | null>;
};

export type DeliveryBatch = {
  id: string;
  batch_number: number;
  first_unit: number;
  last_unit: number;
  specification: string;
  specification_version: number;
  ready_date: string;
  packed_at: string;
  note: string;
  journey_batch_events: BatchEvent[];
};

export const batchSelection = "id,batch_number,first_unit,last_unit,specification,specification_version,ready_date,packed_at,note,journey_batch_events(id,reference_id,sequence,kind,created_at,details)";

export function useDeliveryBatches(user: string, order?: string) {
  return useQuery({
    queryKey: ["market", "delivery-batches", user, order],
    enabled: Boolean(marketClient && order),
    queryFn: async () => {
      const { data, error } = await marketClient!.from("journey_delivery_batches")
        .select(batchSelection).eq("order_id", order!).order("batch_number");
      if (error) throw error;
      return data as DeliveryBatch[];
    },
    refetchInterval: 15000,
  });
}

const quantityOf = (batch: DeliveryBatch) => batch.last_unit - batch.first_unit + 1;
const receivedBy = (batch: DeliveryBatch) => batch.journey_batch_events
  .filter(({ kind }) => kind === "receipt" || kind === "replacement_receipt")
  .reduce((sum, event) => sum + Number(event.details.quantity), 0);

const latestEvent = (batch: DeliveryBatch) => batch.journey_batch_events.reduce<BatchEvent | undefined>(
  (latest, event) => !latest || event.sequence > latest.sequence ? event : latest, undefined);

export function batchStatus(batch: DeliveryBatch, method: "shipping" | "pickup") {
  switch (latestEvent(batch)?.kind) {
    case "proposal": return "Awaiting buyer approval";
    case "approve": return "Approved for handoff";
    case "decline": return "Handoff declined";
    case "handoff": return method === "shipping" ? "Dispatched" : "Ready for pickup";
    case "replacement": return "Replacement proposed";
    case "accept_replacement": return "Replacement accepted";
    case "unresolved": return "Shortage open";
    case "receipt":
    case "replacement_receipt": return receivedBy(batch) === quantityOf(batch) ? "Receipt confirmed" : "Shortage open";
    default: return "Packed";
  }
}

export function eligibleBatchActions(batches: DeliveryBatch[], maker: boolean, method: "shipping" | "pickup") {
  const rules = maker ? [
    { matches: (state?: BatchEvent["kind"]) => state === "approve", label: method === "shipping" ? "Dispatch batch" : "Mark ready for pickup", note: "The buyer approved this handoff.", target: "handoff" },
    { matches: (state?: BatchEvent["kind"]) => state === "receipt" || state === "replacement_receipt" || state === "unresolved",
      label: "Propose replacement", note: "Offer a replacement for the missing units.", target: "replacement" },
    { matches: (state?: BatchEvent["kind"]) => !state || state === "decline", label: "Request handoff approval", note: "Share the handoff details with the buyer.", target: "proposal" },
  ] : [
    { matches: (state?: BatchEvent["kind"]) => state === "handoff", label: "Confirm receipt", note: "Enter the quantity you received.", target: "receipt" },
    { matches: (state?: BatchEvent["kind"]) => state === "proposal", label: "Review handoff", note: "Review the handoff details before approving.", target: "approval" },
    { matches: (state?: BatchEvent["kind"]) => state === "replacement", label: "Review replacement", note: "Review the maker’s replacement proposal.", target: "replacement-review" },
    { matches: (state?: BatchEvent["kind"]) => state === "accept_replacement", label: "Confirm replacement receipt", note: "Enter the replacement quantity you received.", target: "receipt" },
    { matches: (state?: BatchEvent["kind"]) => state === "receipt" || state === "replacement_receipt",
      label: "Review shortage", note: "Review the missing quantity for this batch.", target: "shortage" },
  ];
  const ordered = [...batches].sort((a, b) => a.batch_number - b.batch_number || a.id.localeCompare(b.id));
  return rules.flatMap((rule, priority) => ordered
    .filter((batch) => rule.matches(latestEvent(batch)?.kind) && receivedBy(batch) < quantityOf(batch))
    .map((batch) => ({ label: rule.label, note: rule.note, target: `batch-${batch.id}-${rule.target}`,
      batch: batch.batch_number, priority, recordedAt: latestEvent(batch)?.created_at ?? batch.packed_at })));
}

export function batchNextAction(...args: Parameters<typeof eligibleBatchActions>) {
  return eligibleBatchActions(...args)[0];
}

export function batchProgress(batches: DeliveryBatch[], ordered: number, completed: number) {
  const packed = batches.reduce((sum, batch) => sum + quantityOf(batch), 0);
  const handedOff = batches.filter((batch) => batch.journey_batch_events.some(({ kind }) => kind === "handoff"))
    .reduce((sum, batch) => sum + quantityOf(batch), 0);
  const received = batches.reduce((sum, batch) => sum + receivedBy(batch), 0);
  const openShortage = batches.filter((batch) => batch.journey_batch_events.some(({ kind }) => kind === "receipt"))
    .reduce((sum, batch) => sum + quantityOf(batch) - receivedBy(batch), 0);
  return { ordered, completed, packed, handedOff, received, openShortage,
    awaitingProduction: ordered - completed, awaitingPacking: completed - packed, awaitingHandoff: packed - handedOff,
    awaitingReceipt: handedOff - received - openShortage, outstanding: ordered - received };
}

const labels: Record<BatchEvent["kind"], string> = {
  proposal: "Handoff proposed", approve: "Handoff approved", decline: "Handoff declined",
  handoff: "Handed off", receipt: "Receipt recorded", replacement: "Replacement proposed",
  accept_replacement: "Replacement accepted", replacement_receipt: "Replacement receipt recorded",
  unresolved: "Shortage remains open",
};

function localTime(value: string | number | null) {
  return new Date(String(value)).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function BatchDelivery({ batches, thread, side, method, editable, ordered, completed, allocations, version }: {
  batches: DeliveryBatch[];
  thread: string;
  side: "buyer" | "seller";
  method: "shipping" | "pickup";
  editable: boolean;
  ordered: number;
  completed: number;
  allocations: ReturnType<typeof effectiveAllocations>;
  version: number;
}) {
  const mutation = useMarketMutation();
  const retries = useRef(new Map<string, string>());
  const progress = batchProgress(batches, ordered, completed);
  const maker = side === "seller";
  const eligible = allocations.filter(({ first }) => first <= completed);
  const canPack = editable && maker && progress.awaitingPacking > 0 && eligible.length > 0;
  const next = editable ? batchNextAction(batches, maker, method) : undefined;
  const unitsAt = (kind: BatchEvent["kind"]) => batches
    .filter((batch) => latestEvent(batch)?.kind === kind)
    .reduce((sum, batch) => sum + quantityOf(batch), 0);
  const awaitingApproval = unitsAt("proposal");
  const approved = unitsAt("approve");

  function submit(event: FormEvent<HTMLFormElement>, action: Command, batch?: DeliveryBatch, reference?: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(form);
    void mutation.run(async () => {
      for (const field of ["pickupStart", "pickupEnd"]) {
        if (fields[field]) fields[field] = new Date(String(fields[field])).toISOString();
      }
      const payload = { ...fields, thread, batch: batch?.id, reference, ...(action === "pack" && { version, completed }) };
      const fingerprint = JSON.stringify({ action, payload });
      let requestKey = retries.current.get(fingerprint);
      if (!requestKey) {
        requestKey = crypto.randomUUID();
        retries.current.set(fingerprint, requestKey);
      }
      const { error } = await marketClient!.rpc("journey_batch_delivery", { action, payload: { ...payload, requestKey } });
      if (error) throw error;
    }, action === "pack" ? "Batch packed." : labels[action] + ".");
  }

  return (
    <section className="record journey-stack" aria-label="Batch delivery">
      <OrderFulfilmentSummary ordered={ordered} received={progress.received}>
        <dl className="batch-progress">
        {([
          ["Awaiting production", completed || batches.length ? progress.awaitingProduction : 0],
          ["Awaiting packing", progress.awaitingPacking],
          ["Packed, handoff proposal needed", progress.awaitingHandoff - awaitingApproval - approved],
          ["Awaiting buyer approval", awaitingApproval], ["Approved, awaiting handoff", approved],
          ["Awaiting receipt", progress.awaitingReceipt],
        ] as const).filter(([, value]) => value > 0).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {batches.filter((batch) => batch.journey_batch_events.some(({ kind }) => kind === "receipt") && receivedBy(batch) < quantityOf(batch))
          .map((batch) => <div key={batch.id}><dt>Missing from Batch {batch.batch_number}</dt><dd>{quantityOf(batch) - receivedBy(batch)}</dd></div>)}
        </dl>
      </OrderFulfilmentSummary>
      {next ? <OrderNextAction {...next} expand={next.target.endsWith("-proposal")}>Batch {next.batch}</OrderNextAction>
        : canPack ? <OrderNextAction target="prepare-delivery-batch" label="Prepare delivery batch" note="Completed units are available to pack." expand />
        : editable && maker && progress.awaitingProduction > 0
          ? <OrderNextAction target="order-production-update" label="Update production" note="Record the latest progress on the remaining units." expand />
          : batches.length > 0 && <p>{maker && batches.some((batch) => latestEvent(batch)?.kind === "proposal")
            ? "Awaiting buyer approval." : "No action needed right now."}</p>}
      <h4>Delivery batches</h4>
      {!batches.length && !canPack && <p>No delivery batches yet.</p>}
      {canPack && <details className="order-action-target" id="prepare-delivery-batch" tabIndex={-1}>
        <summary>Prepare Delivery Batch</summary>
        <p>Confirm the selected completed units have been packed. Packing the first batch locks the order allocations.</p>
        {eligible.map(({ first, last, specificationVersion, readyDate }) => {
          const end = Math.min(completed, last);
          const reserved = batches.filter((batch) => batch.first_unit <= end && batch.last_unit >= first);
          if (reserved.reduce((sum, batch) => sum + quantityOf(batch), 0) >= end - first + 1) return null;
          return <form key={first} className="form journey-stack" onSubmit={(event) => submit(event, "pack")}>
            <p>Specification v{specificationVersion} · Completed units {first}–{end}</p>
            {reserved.length > 0 && <p>Packed ranges {reserved.map((batch) => `${batch.first_unit}–${batch.last_unit}`).join(", ")}</p>}
            <label>First unit<input name="first" type="number" min={first} max={end} required /></label>
            <label>Packed quantity<input name="quantity" type="number" min="1" max={end - first + 1} required /></label>
            <label>Planned ready date<input name="readyDate" type="date" defaultValue={readyDate ?? undefined} required /></label>
            <label>Production notes<textarea name="note" maxLength={1000} /></label>
            <button disabled={mutation.pending}>Mark batch packed</button>
          </form>;
        })}
      </details>}
      {batches.map((batch) => {
        const history = [...batch.journey_batch_events].sort((a, b) => a.sequence - b.sequence);
        const latest = history.at(-1);
        const state = latest?.kind;
        const proposal = history.filter(({ kind }) => kind === "proposal").at(-1)?.details;
        const handoffEvent = history.find(({ kind }) => kind === "handoff");
        const handoff = handoffEvent?.details;
        const replacement = history.filter(({ kind }) => kind === "replacement").at(-1)?.details;
        const received = receivedBy(batch);
        const remaining = quantityOf(batch) - received;
        const hasReceipt = history.some(({ kind }) => kind === "receipt");
        const canReplace = hasReceipt && remaining > 0 && state !== "accept_replacement";
        const act = (action: Command) => (event: FormEvent<HTMLFormElement>) => submit(event, action, batch, latest?.id);
        const plan = handoff ?? proposal;
        const target = (name: string) => ({ id: `batch-${batch.id}-${name}`, tabIndex: -1, className: "order-action-target" });
        return <article key={batch.id} className="record journey-stack delivery-batch">
          <header className="delivery-batch-header">
            <h5>Batch {batch.batch_number} · {quantityOf(batch)} units</h5>
            <span className="order-status">{batchStatus(batch, method)}</span>
          </header>
          <p>{batch.specification_version ? `Revised specification · Amendment v${batch.specification_version}` : "Original specification"} · Units {batch.first_unit}–{batch.last_unit} · Planned ready {batch.ready_date}</p>
          {(batch.specification || batch.note) && <details>
            <summary>Specification and notes</summary>
            {batch.specification && <p className="journey-message">{batch.specification}</p>}
            {batch.note && <p className="journey-message">{batch.note}</p>}
          </details>}
          {plan ? <div>
            <p>{method === "shipping" ? "Shipping to" : "Pickup at"} {plan.destination}</p>
            {!handoffEvent && <p>Proposed {method === "shipping" ? "dispatch" : "pickup"} date {plan.date}</p>}
            {handoffEvent && <p>{method === "shipping" ? "Dispatched" : "Marked ready"} {localTime(handoffEvent.created_at)}</p>}
            {plan.pickupStart && <p>{localTime(plan.pickupStart)} – {localTime(plan.pickupEnd)} (your local time)</p>}
            {plan.instructions && <p className="journey-message">{plan.instructions}</p>}
            {handoff?.tracking && <p>{handoff.carrier} · Tracking {handoff.tracking} · Estimated delivery {handoff.estimatedDelivery}</p>}
          </div> : <p>{method === "shipping" ? "Shipping" : "Pickup"}</p>}
          {hasReceipt && <p>{received} received · {remaining ? `${remaining} open shortage` : "Reconciled"}</p>}
          {replacement && <p>Latest replacement · {replacement.quantity} units · {replacement.method} · {replacement.date} {replacement.instructions}</p>}
          <details><summary>Batch history</summary>
            <ol>
              <li>Packed · {localTime(batch.packed_at)}</li>
              {history.map((event) => <li key={event.id}>{labels[event.kind]} · {localTime(event.created_at)}
                {event.details.quantity != null && ` · ${event.details.quantity} units`}
                {event.kind === "proposal" && ` · ${event.details.destination} · ${event.details.date}`}
              </li>)}
            </ol>
          </details>
          {editable && maker && !handoff && <details open={state !== "approve"} {...target("proposal")}>
            <summary>{proposal ? "Revise handoff details" : "Handoff details"}</summary>
            <form key={latest?.id ?? batch.id} className="form journey-stack" onSubmit={act("proposal")}>
            <label>Proposed {method === "shipping" ? "dispatch" : "pickup"} date<input name="date" type="date" required /></label>
            <label>{method === "shipping" ? "Destination" : "Pickup location"}<input name="destination" maxLength={500} required /></label>
            {method === "pickup" && <>
              <label>Pickup window start<input name="pickupStart" type="datetime-local" required /></label>
              <label>Pickup window end<input name="pickupEnd" type="datetime-local" required /></label>
            </>}
            <label>Handoff instructions<textarea name="instructions" maxLength={1000} /></label>
            <button className="button" disabled={mutation.pending}>{proposal ? "Send revised handoff for approval" : "Send batch for approval"}</button>
          </form></details>}
          {editable && !maker && state === "proposal" && <div {...target("approval")} className="actions order-action-target">
            <form onSubmit={act("approve")}><button className="button" disabled={mutation.pending}>Approve batch handoff</button></form>
            <form onSubmit={act("decline")}><button className="outline" disabled={mutation.pending}>Decline batch handoff</button></form>
          </div>}
          {editable && maker && state === "approve" && <form {...target("handoff")} className="form journey-stack order-action-target" onSubmit={act("handoff")}>
            {method === "shipping" && <>
              <label>Carrier<input name="carrier" maxLength={120} required /></label>
              <label>Tracking number<input name="tracking" maxLength={120} required /></label>
              <label>Estimated delivery<input name="estimatedDelivery" type="date" required /></label>
            </>}
            <button className="button" disabled={mutation.pending}>{method === "shipping" ? "Dispatch batch" : "Mark batch ready for pickup"}</button>
          </form>}
          {editable && !maker && (state === "handoff" || state === "accept_replacement") && <form {...target("receipt")} className="form journey-stack order-action-target"
            onSubmit={act(state === "handoff" ? "receipt" : "replacement_receipt")}>
            <label>Quantity received<input name="quantity" type="number" min="0" max={state === "handoff" ? remaining : Number(replacement?.quantity)} required /></label>
            <button className="button" disabled={mutation.pending}>Confirm {state === "handoff" ? "batch" : "replacement"} receipt</button>
          </form>}
          {editable && maker && canReplace && <form {...target("replacement")} className="form journey-stack order-action-target" onSubmit={act("replacement")}>
            <label>Replacement quantity<input name="quantity" type="number" min="1" max={remaining} required /></label>
            <label>Expected replacement date<input name="date" type="date" required /></label>
            <label>Replacement instructions<textarea name="instructions" maxLength={1000} /></label>
            <button disabled={mutation.pending}>Propose replacement</button>
          </form>}
          {editable && !maker && state === "replacement" && <form {...target("replacement-review")} onSubmit={act("accept_replacement")}>
            <button disabled={mutation.pending}>Accept replacement</button>
          </form>}
          {editable && !maker && hasReceipt && remaining > 0 && state !== "unresolved" && <form {...target("shortage")} onSubmit={act("unresolved")}>
            <button className="outline" disabled={mutation.pending}>Report unresolved shortage</button>
          </form>}
        </article>;
      })}
      {mutation.feedback}
    </section>
  );
}
