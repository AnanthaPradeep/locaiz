import { z } from "zod";

export const changeTypes = {
  specification: "Specification", quantity: "Total quantity", ready_date: "Ready date", combined: "Combined",
} as const;
export const changeStatuses: Record<string, string> = {
  requested: "Requested", clarification_requested: "Clarification requested", proposal_received: "Proposal received", accepted: "Accepted", declined: "Declined",
};
export const openChangeStatuses = ["requested", "clarification_requested", "proposal_received"];
const units = z.number().int().min(1).max(1000000);
const readyDate = z.iso.date();
export const requestSchema = z.object({
  type: z.enum(["specification", "quantity", "ready_date", "combined"]),
  affected: units, target: units.optional(), specification: z.string().trim().max(3000),
  readyDate: readyDate.optional(), reason: z.string().trim().min(3).max(1000), notes: z.string().trim().max(1000),
});
export const proposalSchema = z.object({
  affected: units, target: units.optional(), specification: z.string().trim().max(3000),
  readyDate, delta: z.number().int().min(-999999999999).max(999999999999),
  charges: z.enum(["included", "pending"]), notes: z.string().trim().min(3).max(1000),
});
export type ChangeRequestInput = z.infer<typeof requestSchema>;
export type ChangeProposal = {
  schedule?: MakerScheduleRange | null;
  id: string; revision: number; proposed_by: string; created_at: string;
  affected_quantity: number; target_quantity: number | null; specification: string; ready_date: string;
  cost_delta_minor: number; currency: string; charges: "included" | "pending"; impact_notes: string;
  production_revision: number; completed_quantity: number; order_version: number; order_status: string;
};
export type ChangeRequest = {
  initiator_side?: "buyer" | "seller";
  id: string; requested_by: string; created_at: string; change_type: keyof typeof changeTypes; status: string;
  proposed_specification: string; affected_quantity: number; target_quantity: number | null; preferred_ready_date: string | null;
  reason: string; notes: string;
  original: { effectiveQuantity: number; completedQuantity: number; readyDate: string | null };
  journey_order_change_proposals: ChangeProposal[];
};
export type MakerScheduleRange = {
  first: number; last: number; readyDate: string; specification: string;
  scheduleVersion: number; specificationVersion: number;
};
export type OrderAmendment = {
  schedule_only?: boolean;
  id: string; request_id: string; proposal_id: string; version: number; accepted_at: string; accepted_by: string;
  first_unit: number; last_unit: number; effective_quantity: number; completed_at_acceptance: number;
  specification: string; ready_date: string; cost_delta_minor: number; currency: string;
};

type Allocation = {
  first: number; last: number; specification: string; readyDate: string | null;
  specificationVersion: number; scheduleVersion: number;
};

export function effectiveAllocations(quantity: number, specification: string, readyDate: string | null, amendments: OrderAmendment[]) {
  let allocations: Allocation[] = [{ first: 1, last: quantity, specification, readyDate, specificationVersion: 0, scheduleVersion: 0 }];
  for (const amendment of [...amendments].sort((a, b) => a.version - b.version)) {
    const end = amendment.effective_quantity;
    const currentEnd = allocations.at(-1)?.last ?? 0;
    if (currentEnd < end) allocations.push({
      first: currentEnd + 1, last: end, specification: amendment.specification, readyDate: amendment.ready_date,
      specificationVersion: amendment.version, scheduleVersion: amendment.version,
    });
    allocations = allocations.filter(({ first }) => first <= end).flatMap((item) => {
      const value = { ...item, last: Math.min(item.last, end) };
      const first = Math.max(value.first, amendment.first_unit);
      const last = Math.min(value.last, amendment.last_unit);
      if (first > last) return [value];
      return [
        ...(value.first < first ? [{ ...value, last: first - 1 }] : []),
        { ...value, first, last, readyDate: amendment.ready_date, scheduleVersion: amendment.version,
          ...(amendment.specification && { specification: amendment.specification, specificationVersion: amendment.version }) },
        ...(value.last > last ? [{ ...value, first: last + 1 }] : []),
      ];
    }).reduce<Allocation[]>((result, item) => {
      const previous = result.at(-1);
      if (previous && previous.specificationVersion === item.specificationVersion && previous.scheduleVersion === item.scheduleVersion) previous.last = item.last;
      else result.push(item);
      return result;
    }, []);
  }
  return allocations;
}

export function changeEligible(status: string, completed: number, quantity: number, stage?: string, hasHandoff = false) {
  return ["confirmed", "preparing"].includes(status) && completed < quantity && (!stage || stage === "making") && !hasHandoff;
}

export function proposalStale(proposal: ChangeProposal, productionRevision: number, orderVersion: number, status: string, date: string) {
  return proposal.production_revision !== productionRevision || proposal.order_version !== orderVersion
    || proposal.order_status !== status || proposal.ready_date < date;
}
