import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { batchSelection } from "./batch-delivery";
import { calendarDate, calendarEntries, daysLate, projectCommitments, shiftDate, weekStart, type CalendarOrder, type CalendarView, type Commitment } from "./fulfilment-calendar";
import { marketClient } from "./market-foundation";
import { orderActionHref } from "./order-attention";

type CalendarRow = {
  id: string;
  quote_id: string;
  thread_id: string;
  status: string;
  original_ready_date: string | null;
  terms: { requirement?: { title?: string; quantity?: number; product_id?: string }; quote?: { method?: CalendarOrder["method"] } };
  journey_threads: { journey_rfqs: { title: string } | null } | null;
  journey_production_updates: NonNullable<CalendarOrder["production"]>[];
  journey_order_change_requests: { status: string; initiator_side: string }[];
  journey_order_amendments: CalendarOrder["amendments"];
  journey_delivery_batches: CalendarOrder["batches"];
  journey_order_handoffs: (NonNullable<CalendarOrder["handoff"]> & { journey_order_replacements: CalendarOrder["replacements"] }) | null;
};

export async function readCalendarOrders(user: string, business: string, signal: AbortSignal, historyFrom?: string) {
  const orders: CalendarOrder[] = [];
  let cursor: string | undefined;
  for (;;) {
    let request = marketClient!.from("journey_orders").select(
      `id,quote_id,thread_id,status,original_ready_date,terms,journey_threads(journey_rfqs(title)),journey_production_updates(stage,completed_quantity,ready_date),journey_order_change_requests(status,initiator_side),journey_order_amendments(*),journey_delivery_batches(${batchSelection}),journey_order_handoffs(ordered_quantity,received_quantity,created_at,pickup_start,pickup_end,pickup_location,journey_order_replacements(id,quantity,expected_date,proposed_at,received_quantity,received_at,accepted_at))`,
    ).eq("business_id", business).neq("buyer_id", user).neq("status", "cancelled");
    request = historyFrom
      ? request.or(`status.neq.completed,updated_at.gte.${shiftDate(historyFrom, -1)}T00:00:00Z`)
      : request.neq("status", "completed");
    if (cursor) request = request.gt("id", cursor);
    const { data, error } = await request.order("id").limit(40)
      .order("revision", { referencedTable: "journey_production_updates", ascending: false })
      .limit(1, { referencedTable: "journey_production_updates" })
      .order("version", { referencedTable: "journey_order_amendments", ascending: false })
      .in("journey_order_change_requests.status", ["requested", "clarification_requested", "proposal_received"])
      .abortSignal(signal).overrideTypes<CalendarRow[], { merge: false }>();
    if (error) throw error;
    for (const row of data) {
      const originalQuantity = Number(row.terms.requirement?.quantity);
      orders.push({
        id: row.id, thread: row.thread_id, status: row.status,
        quoteId: row.quote_id, productId: row.terms.requirement?.product_id,
        title: row.terms.requirement?.title ?? row.journey_threads?.journey_rfqs?.title ?? "Order",
        originalQuantity, originalReady: row.original_ready_date, method: row.terms.quote?.method ?? "shipping",
        quantity: row.journey_order_amendments[0]?.effective_quantity ?? originalQuantity,
        production: row.journey_production_updates[0], hasAmendment: row.journey_order_amendments.length > 0,
        amendments: row.journey_order_amendments,
        changeStatuses: row.journey_order_change_requests.filter((request) => request.initiator_side !== "seller").map(({status}) => status),
        scheduleStatus: row.journey_order_change_requests.find((request) => request.initiator_side === "seller")?.status,
        batches: row.journey_delivery_batches, handoff: row.journey_order_handoffs ?? undefined,
        replacements: row.journey_order_handoffs?.journey_order_replacements ?? [],
      });
    }
    if (data.length < 40) return orders;
    cursor = data.at(-1)!.id;
  }
}

const views = { today: "Today", week: "This Week", overdue: "Overdue" } as const;
const empty = { today: "No fulfilment commitments are scheduled for today.",
  week: "No confirmed or planned fulfilment commitments for this week.", overdue: "No overdue fulfilment commitments." };
const displayDay = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
const displayShort = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", dateStyle: "medium" });

export function SellerCalendar({ user, business, businessName }: { user: string; business: string; businessName: string }) {
  const [params, setParams] = useSearchParams();
  const [now, setNow] = useState(() => new Date());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = calendarDate(now, timezone);
  const currentWeek = weekStart(today);
  const requested = params.get("calendar");
  const view: CalendarView = requested === "today" || requested === "overdue" ? requested : "week";
  const rawOffset = Number(params.get("weekOffset"));
  const offset = Number.isInteger(rawOffset) && Math.abs(rawOffset) <= 520 ? rawOffset : 0;
  const from = view === "week" ? shiftDate(currentWeek, offset * 7) : today;
  const to = view === "week" ? shiftDate(from, 6) : today;
  const orders = useQuery({
    queryKey: ["market", "seller-calendar", user, business, view, from, to, timezone],
    queryFn: ({ signal }) => readCalendarOrders(user, business, signal, view === "overdue" ? undefined : from),
    refetchInterval: 15000,
  });
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  const entries = (orders.data ?? []).flatMap((order) => projectCommitments(order, timezone));
  const dated = calendarEntries(entries, view, from, to, now, timezone);
  const grouped = new Map<string, Commitment[]>();
  for (const entry of dated) {
    const date = view !== "overdue" && entry.date! < from ? from : entry.date!;
    grouped.set(date, [...(grouped.get(date) ?? []), entry]);
  }
  const undated = entries.filter((entry) => !entry.date && entry.state === "open");
  const time = new Intl.DateTimeFormat(undefined, { timeZone: timezone, timeStyle: "short", dateStyle: "medium" });
  function update(name: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(name, value);
    setParams(next, { replace: true });
  }
  function card(entry: Commitment) {
    const due = entry.end ? calendarDate(new Date(entry.end), timezone) : entry.date;
    const late = due ? daysLate(due, today) : 0;
    return <article className="record calendar-entry" key={entry.id}>
      <header><h4>{entry.title}</h4><span className="order-status">{entry.status}</span></header>
      <p>Order {entry.orderId.slice(0, 8)}{entry.batch !== undefined && ` · Batch ${entry.batch}`}
        {Number.isFinite(entry.quantity) && entry.quantity! > 0 && ` · ${entry.quantity} units`}</p>
      <p><strong>{entry.type}</strong>{!entry.date && " · Date not confirmed"}</p>
      {entry.start && <p>{time.format(new Date(entry.start))}{entry.end && ` – ${time.format(new Date(entry.end))}`}
        {entry.location && ` · ${entry.location}`}</p>}
      {view === "overdue" && <p>{late > 0 ? `${late} ${late === 1 ? "day" : "days"} overdue` : "Pickup window ended"}</p>}
      <Link className={entry.action ? "button" : "outline"} to={orderActionHref("seller", entry.thread, entry.action?.target)}
        aria-label={`${entry.action?.label ?? "View order"} for ${entry.title}${entry.batch !== undefined ? ` batch ${entry.batch}` : ""}`}>
        {entry.action?.label ?? "View order"}
      </Link>
    </article>;
  }
  return <section className="market-stack fulfilment-calendar" aria-labelledby="fulfilment-calendar-title">
    <h2 id="fulfilment-calendar-title">Fulfilment calendar</h2>
    <p>{businessName} · Times shown in {timezone}</p>
    <div className="actions" role="group" aria-label="Calendar view">
      {Object.entries(views).map(([key, label]) => <button type="button" className={view === key ? "button" : "outline"}
        key={key} aria-pressed={view === key} onClick={() => update("calendar", key)}>{label}</button>)}
    </div>
    {view === "week" && <div className="actions" aria-label="Week navigation" role="group">
      <button type="button" className="outline" disabled={offset <= -520} onClick={() => update("weekOffset", String(offset - 1))}>Previous week</button>
      <p aria-live="polite">{displayShort.format(new Date(from + "T00:00:00Z"))} – {displayShort.format(new Date(to + "T00:00:00Z"))}</p>
      <button type="button" className="outline" disabled={offset >= 520} onClick={() => update("weekOffset", String(offset + 1))}>Next week</button>
      {offset !== 0 && <button type="button" className="outline" onClick={() => update("weekOffset", "0")}>Current week</button>}
    </div>}
    {orders.isPending && <p role="status">Loading fulfilment commitments</p>}
    {orders.isError && <div role="alert"><p>Could not refresh the fulfilment calendar.</p>
      <button type="button" className="outline" onClick={() => void orders.refetch()}>Retry calendar</button></div>}
    {orders.isSuccess && <>
      {dated.length === 0 && <p>{empty[view]}</p>}
      {[...grouped].map(([date, commitments]) => <section className="market-stack" key={date}>
        <h3>{displayDay.format(new Date(date + "T00:00:00Z"))}</h3>
        <div className="calendar-entries">{commitments.map(card)}</div>
      </section>)}
      {view !== "overdue" && !!undated.length && <section className="market-stack">
        <h3>Needs scheduling</h3>
        <div className="calendar-entries">{undated.map(card)}</div>
      </section>}
    </>}
  </section>;
}
