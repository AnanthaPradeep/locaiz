import { dateOnly, daysLate, shiftDate } from "./fulfilment-calendar";

export type DeliveryRisk = "risk" | "unknown" | "no_deadline" | "on_track" | "received";
export type DeliveryRow = {
  label: string; first_unit: number; last_unit: number; method: "shipping" | "pickup";
  ready: string | null; eta: string | null; pickup_start: string | null; pickup_end: string | null;
  location: string | null; state: string; source: string; receipt: string | null; risk: DeliveryRisk;
};
export type DeliveryPlan = {
  id: string; thread: string; title: string; maker: string | null; deadline: string | null;
  status: string; quantity: number; method: "shipping" | "pickup"; rows: DeliveryRow[];
};

export const deliveryPlanHref = "/account/buying-journey?view=delivery-plan";
export const deliveryQuantity = (row: DeliveryRow) => row.last_unit - row.first_unit + 1;

export function summarizeDelivery(plan: DeliveryPlan, today: string) {
  const received = plan.rows.filter(({risk}) => risk === "received").reduce((total,row) => total+deliveryQuantity(row),0);
  const active = plan.status !== "completed";
  const atRisk = active ? plan.rows.filter(({risk}) => risk === "risk").reduce((total,row) => total+deliveryQuantity(row),0) : 0;
  const unknown = active && plan.rows.some(({risk,eta}) => risk !== "received" && !eta);
  const overdue = active && !!plan.deadline && plan.deadline < today && received < plan.quantity;
  return {received, outstanding:Math.max(0,plan.quantity-received),atRisk,unknown,overdue,active,
    onTrack:active && !!plan.deadline && !unknown && !atRisk && !overdue};
}

export function scheduleDeliveryImpact(method: "shipping" | "pickup", currentDate: string, proposedDate: string,
  transit: number | null, buyerDeadline: string | null) {
  const deadline = dateOnly(buyerDeadline);
  const estimate = (date: string) => method === "shipping" && transit !== null && Number.isInteger(transit) &&
    transit >= 0 && transit <= 9999 && dateOnly(date) ? dateOnly(shiftDate(date,transit)) : null;
  const current = estimate(currentDate);
  const proposed = estimate(proposedDate);
  return {deadline,current,proposed,daysLate:deadline && proposed ? Math.max(0,daysLate(deadline,proposed)) : null};
}
