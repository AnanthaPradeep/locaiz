import { useRef, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMarketMutation } from "./market-account";
import { marketClient } from "./market-foundation";
import { effectiveAllocations } from "./order-change-model";

type Command = "pack" | "proposal" | "approve" | "decline" | "handoff" | "receipt" |
  "replacement" | "accept_replacement" | "replacement_receipt" | "unresolved";

type BatchEvent = {
  id: string;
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

export const batchSelection = "id,batch_number,first_unit,last_unit,specification,specification_version,ready_date,packed_at,note,journey_batch_events(id,sequence,kind,created_at,details)";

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

  if (!batches.length && !(editable && maker && eligible.length)) return null;
  return (
    <section className="record journey-stack" aria-label="Batch delivery">
      <h4>Batch delivery</h4>
      {batches.length > 0 && <dl className="batch-progress">
        {([
          ["Ordered", progress.ordered], ["Production completed", progress.completed], ["Packed", progress.packed],
          ["Handed off", progress.handedOff], ["Received", progress.received], ["Open shortage", progress.openShortage],
          ["Awaiting production", progress.awaitingProduction], ["Awaiting packing", progress.awaitingPacking],
          ["Awaiting handoff", progress.awaitingHandoff], ["Awaiting receipt", progress.awaitingReceipt],
          ["Outstanding", progress.outstanding],
        ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {editable && maker && progress.awaitingPacking > 0 && <details>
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
        const handoff = history.find(({ kind }) => kind === "handoff")?.details;
        const replacement = history.filter(({ kind }) => kind === "replacement").at(-1)?.details;
        const received = receivedBy(batch);
        const remaining = quantityOf(batch) - received;
        const hasReceipt = history.some(({ kind }) => kind === "receipt");
        const canReplace = hasReceipt && remaining > 0 && state !== "accept_replacement";
        const act = (action: Command) => (event: FormEvent<HTMLFormElement>) => submit(event, action, batch, latest?.id);
        const plan = handoff ?? proposal;
        return <article key={batch.id} className="record journey-stack">
          <h5>Batch {batch.batch_number} · {quantityOf(batch)} units</h5>
          <p>Units {batch.first_unit}–{batch.last_unit} · Specification v{batch.specification_version} · Ready {batch.ready_date}</p>
          {batch.specification && <p className="journey-message">{batch.specification}</p>}
          {batch.note && <p className="journey-message">{batch.note}</p>}
          {plan && <div>
            <p>{method === "shipping" ? "Shipping" : "Pickup"} · {plan.destination} · {plan.date}</p>
            {plan.pickupStart && <p>{localTime(plan.pickupStart)} – {localTime(plan.pickupEnd)} (your local time)</p>}
            {plan.instructions && <p className="journey-message">{plan.instructions}</p>}
            {handoff?.tracking && <p>{handoff.carrier} · Tracking {handoff.tracking} · Estimated delivery {handoff.estimatedDelivery}</p>}
          </div>}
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
          {editable && maker && !handoff && <form key={latest?.id ?? batch.id} className="form journey-stack" onSubmit={act("proposal")}>
            <label>Proposed {method === "shipping" ? "dispatch" : "pickup"} date<input name="date" type="date" required /></label>
            <label>{method === "shipping" ? "Destination" : "Pickup location"}<input name="destination" maxLength={500} required /></label>
            {method === "pickup" && <>
              <label>Pickup window start<input name="pickupStart" type="datetime-local" required /></label>
              <label>Pickup window end<input name="pickupEnd" type="datetime-local" required /></label>
            </>}
            <label>Handoff instructions<textarea name="instructions" maxLength={1000} /></label>
            <button disabled={mutation.pending}>{proposal ? "Send revised handoff for approval" : "Send batch for approval"}</button>
          </form>}
          {editable && !maker && state === "proposal" && <div className="actions">
            <form onSubmit={act("approve")}><button disabled={mutation.pending}>Approve batch handoff</button></form>
            <form onSubmit={act("decline")}><button className="outline" disabled={mutation.pending}>Decline batch handoff</button></form>
          </div>}
          {editable && maker && state === "approve" && <form className="form journey-stack" onSubmit={act("handoff")}>
            {method === "shipping" && <>
              <label>Carrier<input name="carrier" maxLength={120} required /></label>
              <label>Tracking number<input name="tracking" maxLength={120} required /></label>
              <label>Estimated delivery<input name="estimatedDelivery" type="date" required /></label>
            </>}
            <button disabled={mutation.pending}>{method === "shipping" ? "Dispatch batch" : "Mark batch ready for pickup"}</button>
          </form>}
          {editable && !maker && (state === "handoff" || state === "accept_replacement") && <form className="form journey-stack"
            onSubmit={act(state === "handoff" ? "receipt" : "replacement_receipt")}>
            <label>Quantity received<input name="quantity" type="number" min="0" max={state === "handoff" ? remaining : Number(replacement?.quantity)} required /></label>
            <button disabled={mutation.pending}>Confirm {state === "handoff" ? "batch" : "replacement"} receipt</button>
          </form>}
          {editable && maker && canReplace && <form className="form journey-stack" onSubmit={act("replacement")}>
            <label>Replacement quantity<input name="quantity" type="number" min="1" max={remaining} required /></label>
            <label>Expected replacement date<input name="date" type="date" required /></label>
            <label>Replacement instructions<textarea name="instructions" maxLength={1000} /></label>
            <button disabled={mutation.pending}>Propose replacement</button>
          </form>}
          {editable && !maker && state === "replacement" && <form onSubmit={act("accept_replacement")}>
            <button disabled={mutation.pending}>Accept replacement</button>
          </form>}
          {editable && !maker && hasReceipt && remaining > 0 && state !== "unresolved" && <form onSubmit={act("unresolved")}>
            <button className="outline" disabled={mutation.pending}>Report unresolved shortage</button>
          </form>}
        </article>;
      })}
      {mutation.feedback}
    </section>
  );
}
