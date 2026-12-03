import { describe, expect, it } from "vitest";
import { changeEligible, effectiveAllocations, proposalSchema, proposalStale, requestSchema, type OrderAmendment } from "./order-change-model";

const amendment = (values: Partial<OrderAmendment> = {}): OrderAmendment => ({
  id: "amendment", request_id: "request", proposal_id: "proposal", version: 1, accepted_at: "", accepted_by: "buyer",
  first_unit: 61, last_unit: 100, effective_quantity: 100, completed_at_acceptance: 60,
  specification: "15 cm handle", ready_date: "2027-01-10", cost_delta_minor: 1200, currency: "INR", ...values,
});

describe("order change allocations", () => {
  it("preserves completed specifications and splits later schedule-only updates", () => {
    const first = amendment();
    const second = amendment({ version: 2, first_unit: 71, last_unit: 90, completed_at_acceptance: 70, specification: "", ready_date: "2027-01-15" });
    const result = effectiveAllocations(100, "12 cm handle", "2027-01-01", [second, first]);
    expect(result.map(({ first, last, specificationVersion, scheduleVersion }) => [first, last, specificationVersion, scheduleVersion]))
      .toEqual([[1, 60, 0, 0], [61, 70, 1, 1], [71, 90, 1, 2], [91, 100, 1, 1]]);
    expect(result[0].specification).toBe("12 cm handle");
    expect(result[2].specification).toBe("15 cm handle");
  });

  it("extends and trims the unfinished sequence without duplicating completed units", () => {
    const increase = amendment({ effective_quantity: 120, last_unit: 120 });
    const decrease = amendment({ version: 2, effective_quantity: 90, first_unit: 71, last_unit: 90, completed_at_acceptance: 70, specification: "17 cm handle" });
    const result = effectiveAllocations(100, "12 cm handle", null, [increase, decrease]);
    expect(result.map(({ first, last }) => [first, last])).toEqual([[1, 60], [61, 70], [71, 90]]);
    expect(result.reduce((sum, item) => sum + item.last - item.first + 1, 0)).toBe(90);
    expect(effectiveAllocations(100, "12 cm handle", null, [increase]).at(-1)?.last).toBe(120);
  });

  it("validates signed deltas, positive units, and current proposal context", () => {
    expect(proposalSchema.safeParse({ affected: 4, specification: "Finish", readyDate: "2027-02-01", delta: -500, charges: "pending", notes: "Smaller lot" }).success).toBe(true);
    expect(requestSchema.safeParse({ type: "specification", affected: 0, specification: "Finish", reason: "Different finish", notes: "" }).success).toBe(false);
    expect(changeEligible("preparing", 60, 100, "making")).toBe(true);
    expect(changeEligible("preparing", 60, 100, "making", true)).toBe(false);
    expect(changeEligible("preparing", 100, 100, "packed")).toBe(false);
    const basis = { production_revision: 2, order_version: 1, order_status: "preparing", ready_date: "2027-02-01" } as Parameters<typeof proposalStale>[0];
    expect(proposalStale(basis, 2, 1, "preparing", "2027-01-31")).toBe(false);
    expect(proposalStale(basis, 3, 1, "preparing", "2027-01-31")).toBe(true);
    expect(proposalStale(basis, 2, 2, "preparing", "2027-01-31")).toBe(true);
  });
});
