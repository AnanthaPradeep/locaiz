import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { batchProgress, batchSelection } from "./batch-delivery";
import { marketClient } from "./market-foundation";
import { orderActionHref, orderAttention, type AttentionAction, type AttentionOrder, type AttentionRole } from "./order-attention";

type OrderRow = {
  id: string;
  thread_id: string;
  status: string;
  updated_at: string;
  terms: { requirement?: { title?: string; quantity?: number }; quote?: { method?: "shipping" | "pickup" } };
  sourcing_businesses: { name: string } | null;
  journey_threads: { journey_rfqs: { title: string } | null } | null;
  journey_production_updates: (NonNullable<AttentionOrder["production"]> & { revision: number })[];
  journey_order_change_requests: { status: string; initiator_side: string }[];
  journey_order_amendments: { version: number; effective_quantity: number }[];
  journey_delivery_batches: AttentionOrder["batches"];
  journey_order_handoffs: (NonNullable<AttentionOrder["handoff"]> & { journey_order_replacements: AttentionOrder["replacements"] }) | null;
};

const filters = { all: "All orders", action: "Needs my action", waiting: "Waiting on other party", completed: "Completed" } as const;
const pageSize = 20;

export function OrderAttentionList({ user, role, business }: { user: string; role: AttentionRole; business?: string }) {
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get("orderPage"));
  const page = Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage : 0;
  const requestedFilter = params.get("attention") ?? "all";
  const filter = Object.hasOwn(filters, requestedFilter) ? requestedFilter as keyof typeof filters : "all";
  function update(name: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(name, value);
    setParams(next, { replace: true });
  }
  const orders = useQuery({
    queryKey: ["market", "order-attention", user, role, business, page],
    queryFn: async ({ signal }) => {
      let query = marketClient!.from("journey_orders").select(
        `id,thread_id,status,updated_at,terms,sourcing_businesses(name),journey_threads(journey_rfqs(title)),journey_production_updates(revision,stage,completed_quantity),journey_order_change_requests(status,initiator_side),journey_order_amendments(version,effective_quantity),journey_delivery_batches(${batchSelection}),journey_order_handoffs(ordered_quantity,received_quantity,journey_order_replacements(received_quantity,received_at,accepted_at))`,
      );
      query = role === "buyer" ? query.eq("buyer_id", user) : query.eq("business_id", business!).neq("buyer_id", user);
      const { data, error } = await query.order("updated_at", { ascending: false }).order("id")
        .order("revision", { referencedTable: "journey_production_updates", ascending: false })
        .limit(1, { referencedTable: "journey_production_updates" })
        .order("version", { referencedTable: "journey_order_amendments", ascending: false })
        .limit(1, { referencedTable: "journey_order_amendments" })
        .in("journey_order_change_requests.status", ["requested", "clarification_requested", "proposal_received"])
        .range(page * pageSize, (page + 1) * pageSize)
        .abortSignal(signal).overrideTypes<OrderRow[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    refetchInterval: 15000,
  });
  const rows = (orders.data ?? []).slice(0, pageSize).map((row) => {
    const amendment = row.journey_order_amendments[0];
    const order: AttentionOrder = {
      status: row.status, method: row.terms.quote?.method ?? "shipping",
      quantity: amendment?.effective_quantity ?? Number(row.terms.requirement?.quantity),
      production: row.journey_production_updates[0],
      changeStatuses: row.journey_order_change_requests.filter((request) => request.initiator_side !== "seller").map(({status}) => status),
      scheduleStatus: row.journey_order_change_requests.find((request) => request.initiator_side === "seller")?.status,
      hasAmendment: Boolean(amendment), batches: row.journey_delivery_batches,
      handoff: row.journey_order_handoffs, replacements: row.journey_order_handoffs?.journey_order_replacements ?? [],
    };
    const attention = orderAttention(order, role);
    const progress = order.batches.length ? batchProgress(order.batches, order.quantity, order.production?.completed_quantity ?? 0) : undefined;
    const recent = order.batches.reduce((latest, batch) => batch.journey_batch_events.reduce(
      (date, event) => event.created_at > date ? event.created_at : date, latest), row.updated_at);
    return { row, attention, order, progress, recent };
  });
  const visible = rows.filter(({ attention }) => filter === "all" || attention.filter === filter);
  if (filter !== "all") visible.sort((a, b) => {
    const first = a.attention.actions[0];
    const second = b.attention.actions[0];
    return (first?.priority ?? 0) - (second?.priority ?? 0) ||
      (second?.recordedAt ?? b.recent).localeCompare(first?.recordedAt ?? a.recent) || a.row.id.localeCompare(b.row.id);
  });
  function actionLink(thread: string, action: AttentionAction, primary = false) {
    return <Link className={primary ? "button" : undefined} to={orderActionHref(role, thread, action.target)}>
      {action.label}{action.batch !== undefined && ` · Batch ${action.batch}`}
    </Link>;
  }
  return <section aria-label="Order attention" className="journey-stack">
    <label>Filter orders
      <select value={filter} onChange={(event) => update("attention", event.target.value)}>
        {Object.entries(filters).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select>
    </label>
    {orders.isPending && <p role="status">Loading orders</p>}
    {orders.isError && <div role="alert"><p>Orders could not be refreshed.</p>
      <button type="button" className="outline" onClick={() => void orders.refetch()}>Retry orders</button></div>}
    {!orders.isError && orders.data && <>
      <p role="status">{visible.length} of {rows.length} orders on this page</p>
      {!visible.length && <p>{filter === "all" ? "No orders on this page." : "No orders match this filter on this page."}</p>}
      {visible.map(({ row, attention, order, progress }) => <article className="record journey-stack delivery-batch" key={row.id}>
        <header className="delivery-batch-header">
          <div><h3>{row.terms.requirement?.title ?? row.journey_threads?.journey_rfqs?.title ?? "Order"}</h3>
            <p>Order {row.id.slice(0, 8)}{role === "buyer" && row.sourcing_businesses?.name && ` · ${row.sourcing_businesses.name}`}</p></div>
          <span className="order-status">{attention.reason}</span>
        </header>
        <p>{row.status[0]?.toUpperCase() + row.status.slice(1)} · {row.terms.quote?.method === "pickup" ? "Pickup" : "Shipping"}</p>
        {progress ? <p>{progress.received} of {progress.ordered} received
          {progress.awaitingProduction > 0 && ` · ${progress.awaitingProduction} awaiting production`}
          {progress.openShortage > 0 && ` · ${progress.openShortage} missing`}</p>
          : Number.isInteger(order.quantity) && order.quantity > 0 && <p>{order.quantity} ordered</p>}
        <div className="actions">
          {attention.actions[0] && actionLink(row.thread_id, attention.actions[0], true)}
          <Link to={orderActionHref(role, row.thread_id)}>View order</Link>
        </div>
        {attention.actions.length > 1 && <details>
          <summary>View all actions · +{attention.actions.length - 1} more</summary>
          <ul>{attention.actions.slice(1).map((action) => <li key={action.target}>{actionLink(row.thread_id, action)}</li>)}</ul>
        </details>}
      </article>)}
    </>}
    <div className="actions">
      <button type="button" className="outline" disabled={!page || orders.isFetching} onClick={() => update("orderPage", String(page - 1))}>Previous</button>
      <span>Page {page + 1}</span>
      <button type="button" className="outline" disabled={(orders.data?.length ?? 0) <= pageSize || orders.isFetching} onClick={() => update("orderPage", String(page + 1))}>Next</button>
    </div>
  </section>;
}
