import { batchProgress, eligibleBatchActions, type DeliveryBatch } from "./batch-delivery";
import { openChangeStatuses } from "./order-change-model";

export type AttentionRole = "buyer" | "seller";
export type AttentionAction = { label: string; target: string; batch?: number; priority?: number; recordedAt?: string };
export type AttentionOrder = {
  status: string;
  method: "shipping" | "pickup";
  quantity: number;
  production?: { stage: string; completed_quantity: number };
  changeStatuses: string[];
  scheduleStatus?: string;
  hasAmendment: boolean;
  batches: DeliveryBatch[];
  handoff?: { ordered_quantity: number; received_quantity: number | null } | null;
  replacements: { received_quantity: number | null; accepted_at: string | null; received_at: string | null }[];
};

export function orderActions(order: AttentionOrder, role: AttentionRole): AttentionAction[] {
  const { status, method, batches, handoff, replacements, production } = order;
  if (status === "completed" || status === "cancelled") return [];
  const buyer = role === "buyer";
  if (handoff) {
    if (buyer && handoff.received_quantity === null && ["dispatched", "ready"].includes(status)) {
      return [{ label: "Confirm receipt", target: "legacy-receipt" }];
    }
    if (status === "disputed" && handoff.received_quantity !== null &&
      handoff.received_quantity + replacements.reduce((total, item) => total + (item.received_quantity ?? 0), 0) < handoff.ordered_quantity) {
      const pending = replacements.find(({ received_at }) => received_at === null);
      if (!buyer && !pending) return [{ label: "Propose replacement", target: "legacy-replacement" }];
      if (buyer && pending) return [{ label: pending.accepted_at ? "Confirm replacement receipt" : "Review replacement", target: "legacy-replacement" }];
    }
    return [];
  }
  if (!["confirmed", "preparing"].includes(status) || !Number.isInteger(order.quantity) || order.quantity <= 0) return [];
  const completed = production?.completed_quantity ?? 0;
  const batchEditable = status === "preparing" && !order.changeStatuses.some((state) => openChangeStatuses.includes(state));
  const actions: AttentionAction[] = batchEditable ? eligibleBatchActions(batches, !buyer, method) : [];
  if (buyer && order.scheduleStatus === "proposal_received") actions.unshift({label:"Review schedule change",target:"order-schedule-change",priority:0});
  if (!buyer && order.scheduleStatus === "clarification_requested") actions.unshift({label:"Review schedule clarification",target:"order-schedule-change",priority:0});
  if (buyer) return actions;
  const progress = batchProgress(batches, order.quantity, completed);
  if (batchEditable && progress.awaitingPacking > 0) {
    actions.push({ label: "Prepare delivery batch", target: "prepare-delivery-batch", priority: 3 });
  }
  if (!batches.length && status === "preparing" &&
    ((!production && !order.hasAmendment) || production?.stage === "packed")) {
    actions.push({ label: method === "pickup" ? "Enter pickup details" : "Enter shipping details", target: "legacy-handoff", priority: 4 });
  }
  if (!actions.length && (completed < order.quantity || production?.stage === "quality_check" || (production?.stage === "making" && !batches.length))) {
    actions.push({ label: "Update production", target: "order-production-update", priority: 5 });
  }
  return actions;
}

export function orderAttention(order: AttentionOrder, role: AttentionRole) {
  const actions = orderActions(order, role);
  if (order.status === "completed") return { filter: "completed", actions, reason: "Completed" } as const;
  if (actions.length) return { filter: "action", actions, reason: "Needs my action" } as const;
  if (role === "seller" && order.scheduleStatus === "proposal_received") {
    return {filter:"waiting",actions,reason:"Waiting for buyer schedule approval"} as const;
  }
  if (["confirmed", "preparing", "ready", "dispatched"].includes(order.status) &&
    orderActions(order, role === "buyer" ? "seller" : "buyer").length) {
    return { filter: "waiting", actions, reason: role === "buyer" ? "Waiting on maker" : "Waiting on buyer" } as const;
  }
  return { filter: "all", actions, reason: order.status === "cancelled" ? "Cancelled" :
    order.status === "disputed" ? "Disputed" : "No action needed right now" } as const;
}

export function orderActionHref(role: AttentionRole, thread: string, target?: string) {
  const params = new URLSearchParams({ thread });
  params.set("focus", target ?? "project-handoff-order");
  return (role === "buyer" ? "/account/journey?" : "/business/journey?") + params;
}
