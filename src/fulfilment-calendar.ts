import { effectiveAllocations, type OrderAmendment } from "./order-change-model";
import { orderActions, type AttentionAction, type AttentionOrder } from "./order-attention";

export type CalendarView = "today" | "week" | "overdue";
type Replacement = AttentionOrder["replacements"][number] & { id: string; quantity: number; expected_date: string; proposed_at: string };
export type CalendarOrder = Omit<AttentionOrder, "production" | "handoff" | "replacements"> & {
  id: string;
  thread: string;
  quoteId?: string;
  productId?: string;
  title: string;
  originalQuantity: number;
  originalReady: string | null;
  amendments: OrderAmendment[];
  production?: NonNullable<AttentionOrder["production"]> & { ready_date: string | null };
  handoff?: NonNullable<AttentionOrder["handoff"]> & {
    created_at: string; pickup_start: string | null; pickup_end: string | null; pickup_location: string | null;
  };
  replacements: Replacement[];
};

export type Commitment = {
  id: string;
  orderId: string;
  thread: string;
  title: string;
  type: string;
  status: string;
  date: string | null;
  batch?: number;
  quantity?: number;
  start?: string;
  end?: string;
  location?: string;
  state: "open" | "proposed" | "done";
  action?: AttentionAction;
};

export function calendarDate(instant: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

// UTC is used only for arithmetic on civil date keys, never for displaying a pickup time.
export function shiftDate(date: string, days: number) {
  const instant = new Date(date + "T00:00:00Z");
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
}

export function weekStart(date: string) {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return shiftDate(date, -((day + 6) % 7));
}

export function daysLate(date: string, today: string) {
  return (Date.parse(today + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000;
}

export function dateOnly(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : null;
}

function timestamp(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined;
}

export function projectCommitments(order: CalendarOrder, timezone: string): Commitment[] {
  if (order.status === "cancelled") return [];
  const actions = orderActions(order, "seller");
  const action = (target: string) => actions.find((item) => item.target === target);
  const entries: Commitment[] = [];
  const add = (key: string, entry: Omit<Commitment, "id" | "orderId" | "thread" | "title">) =>
    entries.push({ ...entry, id: order.id + ":" + key, orderId: order.id, thread: order.thread, title: order.title });
  const instantDate = (value?: string) => value ? calendarDate(new Date(value), timezone) : null;

  if (!order.handoff && ["confirmed", "preparing"].includes(order.status) && order.originalQuantity > 0) {
    const completed = order.production?.completed_quantity ?? 0;
    for (const allocation of effectiveAllocations(order.originalQuantity, "", order.originalReady, order.amendments)) {
      const overlaps = (last: number) => order.batches.reduce((count, batch) =>
        count + Math.max(0, Math.min(last, batch.last_unit) - Math.max(allocation.first, batch.first_unit) + 1), 0);
      const remaining = allocation.last - allocation.first + 1 - overlaps(allocation.last);
      const ready = Math.max(0, Math.min(completed, allocation.last) - allocation.first + 1 - overlaps(Math.min(completed, allocation.last)));
      if (remaining <= 0) continue;
      const date = dateOnly(allocation.scheduleVersion ? allocation.readyDate : order.production?.ready_date ?? allocation.readyDate);
      const key = "production:" + allocation.first;
      if (order.production?.stage === "packed") {
        add(key, { type: "Planned readiness", date, quantity: remaining, status: "Packed", state: "done",
          action: action("legacy-handoff") });
      } else {
        if (ready > 0) add(key + ":ready", { type: "Planned readiness", date, quantity: ready, status: "Ready to pack", state: "open",
          action: action("prepare-delivery-batch") });
        if (remaining > ready) add(key, { type: "Planned readiness", date, quantity: remaining - ready, status: "In production", state: "open",
          action: action("order-production-update") });
      }
    }
  }

  for (const batch of order.batches) {
    const quantity = batch.last_unit - batch.first_unit + 1;
    const events = [...batch.journey_batch_events].sort((a, b) => b.sequence - a.sequence);
    const latest = events[0];
    const handoff = events.find(({ kind }) => kind === "handoff");
    const receipt = events.find(({ kind }) => kind === "receipt");
    const proposal = latest?.kind === "proposal" ? latest : latest?.kind === "approve"
      ? events.find(({ id, kind }) => id === latest.reference_id && kind === "proposal") : undefined;
    if (!proposal && !handoff) add(batch.id + ":packed", {
      type: "Planned readiness", status: "Packed", state: "done", date: dateOnly(batch.ready_date),
      quantity, batch: batch.batch_number, action: action(`batch-${batch.id}-proposal`),
    });
    const plan = handoff ?? proposal;
    if (plan) {
      const pickup = plan.details.method === "pickup" || order.method === "pickup";
      const start = pickup ? timestamp(plan.details.pickupStart) : undefined;
      const end = pickup ? timestamp(plan.details.pickupEnd) : undefined;
      const proposed = !handoff && latest?.kind === "proposal";
      const done = pickup ? Boolean(receipt) : Boolean(handoff);
      add(batch.id + ":handoff", {
        type: pickup ? "Pickup window" : proposed ? "Proposed dispatch" : "Approved dispatch",
        status: proposed ? "Awaiting buyer approval" : done ? pickup ? "Collected" : "Dispatched" :
          pickup ? handoff ? "Ready for pickup" : "Approved — prepare pickup" : "Approved — ready to dispatch",
        state: proposed ? "proposed" : done ? "done" : "open",
        date: pickup ? instantDate(start) : dateOnly(plan.details.date),
        start, end, location: pickup && typeof plan.details.destination === "string" ? plan.details.destination : undefined,
        quantity, batch: batch.batch_number, action: proposed || handoff ? undefined : action(`batch-${batch.id}-handoff`),
      });
    }
    const replacement = events.find(({ kind }) => kind === "replacement");
    if (replacement) {
      const accepted = events.find(({ kind, reference_id }) => kind === "accept_replacement" && reference_id === replacement.id);
      const received = accepted && events.find(({ kind, reference_id }) => kind === "replacement_receipt" && reference_id === accepted.id);
      const units = Number(replacement.details.quantity);
      const short = received && Number(received.details.quantity) < units;
      add(batch.id + ":replacement", {
        type: accepted ? "Replacement commitment" : "Proposed replacement", date: dateOnly(replacement.details.date),
        status: received ? short ? "Unresolved shortage" : "Replacement received" : accepted ? "Replacement pending" : "Awaiting buyer acceptance",
        state: accepted ? received && !short ? "done" : "open" : "proposed", batch: batch.batch_number,
        quantity: short ? units - Number(received.details.quantity) : units, action: short ? action(`batch-${batch.id}-replacement`) : undefined,
      });
    }
  }

  if (order.handoff) {
    const handoff = order.handoff;
    const pickup = order.method === "pickup";
    const start = timestamp(handoff.pickup_start);
    const end = timestamp(handoff.pickup_end);
    const done = !pickup || handoff.received_quantity !== null;
    add("legacy-handoff", {
      type: pickup ? "Pickup window" : "Dispatch", status: pickup ? done ? "Collected" : "Ready for pickup" : "Dispatched",
      state: done ? "done" : "open", date: instantDate(pickup ? start : timestamp(handoff.created_at)),
      start, end, location: handoff.pickup_location ?? undefined, quantity: handoff.ordered_quantity,
    });
    const replacement = [...order.replacements].sort((a, b) => b.proposed_at.localeCompare(a.proposed_at) || a.id.localeCompare(b.id))[0];
    if (replacement) {
      const done = replacement.received_at !== null && replacement.received_quantity === replacement.quantity;
      add("legacy-replacement", {
        type: replacement.accepted_at ? "Replacement commitment" : "Proposed replacement", date: dateOnly(replacement.expected_date),
        state: done ? "done" : replacement.accepted_at ? "open" : "proposed",
        status: done ? "Replacement received" : replacement.received_at ? "Unresolved shortage" :
          replacement.accepted_at ? "Replacement pending" : "Awaiting buyer acceptance",
        quantity: replacement.quantity - (replacement.received_quantity ?? 0), action: action("legacy-replacement"),
      });
    }
  }
  return order.status === "completed" ? entries.map((entry) => ({ ...entry, state: "done", action: undefined })) : entries;
}

export function calendarEntries(entries: Commitment[], view: CalendarView, from: string, to: string, now: Date, timezone: string) {
  const today = calendarDate(now, timezone);
  return entries.filter((entry) => {
    if (!entry.date) return false;
    if (view === "overdue") return entry.state === "open" &&
      (entry.end ? Date.parse(entry.end) < now.getTime() : entry.date < today);
    const endDate = entry.end ? calendarDate(new Date(entry.end), timezone) : entry.date;
    return entry.date <= to && endDate >= from;
  }).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") ||
    (a.start ? Date.parse(a.start) : Infinity) - (b.start ? Date.parse(b.start) : Infinity) || a.id.localeCompare(b.id));
}
