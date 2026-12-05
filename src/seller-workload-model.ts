import { dateOnly, weekStart, type CalendarOrder } from "./fulfilment-calendar";
import { effectiveAllocations } from "./order-change-model";
import { orderActions } from "./order-attention";

export type CapacityGroup = { id: string; name: string; unit: string; active: boolean };
export type AllocationGroup = {
  order_id: string; first_unit: number; last_unit: number; group_id: string; updated_at: string;
};
export type WorkloadItem = {
  orderId: string; thread: string; title: string; first: number; last: number;
  pending: number; packed: number; readyDate: string | null; week: string | null; groupId?: string;
  batchAction?: string;
};

export function pendingWorkload(orders: CalendarOrder[], products: Map<string, string>,
  quotes: Map<string, string>, mappings: AllocationGroup[]): WorkloadItem[] {
  const result: WorkloadItem[] = [];
  for (const order of orders) {
    if (!["confirmed", "preparing"].includes(order.status) || order.handoff ||
      order.production?.stage === "packed" || !(order.originalQuantity > 0)) continue;
    const completed = order.production?.completed_quantity ?? 0;
    const batchAction = orderActions(order, "seller").find(({target}) => target === "prepare-delivery-batch")?.target;
    const assignments = mappings.filter((entry) => entry.order_id === order.id)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.first_unit - b.first_unit || a.last_unit - b.last_unit);
    for (const allocation of effectiveAllocations(order.originalQuantity, "", order.originalReady, order.amendments)) {
      const readyDate = dateOnly(allocation.scheduleVersion ? allocation.readyDate : order.production?.ready_date ?? allocation.readyDate);
      const boundaries = new Set([allocation.first, allocation.last + 1]);
      for (const assignment of assignments) {
        if (assignment.first_unit > allocation.last || assignment.last_unit < allocation.first) continue;
        boundaries.add(Math.max(allocation.first, assignment.first_unit));
        boundaries.add(Math.min(allocation.last + 1, assignment.last_unit + 1));
      }
      const sorted = [...boundaries].sort((a, b) => a - b);
      for (const [index, first] of sorted.slice(0, -1).entries()) {
        const last = sorted[index + 1] - 1;
        const start = Math.max(first, completed + 1);
        const ranges = order.batches.map((batch) => [Math.max(start, batch.first_unit), Math.min(last, batch.last_unit)])
          .filter(([a, b]) => a <= b).sort(([a], [b]) => a - b);
        let packed = 0;
        let countedUntil = start - 1;
        for (const [a, b] of ranges) {
          packed += Math.max(0, b - Math.max(a, countedUntil + 1) + 1);
          countedUntil = Math.max(countedUntil, b);
        }
        const pending = last - start + 1 - packed;
        if (pending <= 0) continue;
        const groupId = (order.productId ? products.get(order.productId) : undefined)
          ?? assignments.find((entry) => entry.first_unit <= first && entry.last_unit >= last)?.group_id
          ?? (order.quoteId ? quotes.get(order.quoteId) : undefined);
        result.push({ orderId: order.id, thread: order.thread, title: order.title, first, last, pending, packed,
          readyDate, week: readyDate ? weekStart(readyDate) : null, groupId, batchAction });
      }
    }
  }
  return result;
}

export function capacityFor(items: WorkloadItem[], group: string, week: string, capacity: number | null, proposed = 0) {
  const confirmed = items.filter((item) => item.groupId === group && item.week === week);
  const pending = confirmed.reduce((total, item) => total + item.pending, 0);
  const incomplete = items.some((item) => (!item.groupId || item.groupId === group) &&
    (!item.week || (!item.groupId && item.week === week)));
  const available = capacity === null ? null : Math.max(0, capacity - pending);
  const overbooked = capacity === null ? null : Math.max(0, pending - capacity);
  return { confirmed, pending, capacity, incomplete, available, overbooked,
    projected: capacity === null ? null : Math.max(0, pending + proposed - capacity),
    additionalOverage: available === null ? null : Math.max(0, proposed - available) };
}
