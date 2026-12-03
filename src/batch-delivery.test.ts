import { describe, expect, it } from "vitest";
import { batchNextAction, batchProgress, batchStatus, type DeliveryBatch } from "./batch-delivery";

function batch(first: number, last: number, events: DeliveryBatch["journey_batch_events"] = []): DeliveryBatch {
  return {
    id: String(first), batch_number: first, first_unit: first, last_unit: last, specification_version: 0,
    specification: "Loop handle", ready_date: "2026-12-10", packed_at: "2026-12-10T12:00:00Z",
    note: "", journey_batch_events: events,
  };
}

function event(kind: DeliveryBatch["journey_batch_events"][number]["kind"], quantity: number, sequence: number) {
  return { id: String(sequence), sequence, kind, details: { quantity }, created_at: "2026-12-10T12:00:00Z" };
}

describe("batch delivery progress", () => {
  const short = [event("handoff", 60, 1), event("receipt", 58, 2)];
  it("keeps a shortage distinct from unfinished production", () => {
    expect(batchProgress([batch(1, 60, short)], 100, 60)).toMatchObject({
      packed: 60, handedOff: 60, received: 58, openShortage: 2, awaitingProduction: 40, awaitingReceipt: 0, outstanding: 42,
    });
  });
  it("counts replacement receipts once and waits for the second batch", () => {
    const reconciled = batch(1, 60, [...short, event("replacement_receipt", 2, 3)]);
    const dispatched = batch(61, 100, [event("handoff", 40, 1)]);
    expect(batchProgress([reconciled, dispatched], 100, 100)).toMatchObject({
      received: 60, openShortage: 0, awaitingProduction: 0, awaitingReceipt: 40, outstanding: 40,
    });
  });
  it("chooses receipt ahead of another approval, with role-specific targets", () => {
    const proposed = batch(1, 60, [event("proposal", 60, 1)]);
    const dispatched = batch(61, 100, [event("handoff", 40, 1)]);
    expect(batchNextAction([proposed, dispatched], false, "shipping")?.target).toBe("batch-61-receipt");
    expect(batchNextAction([proposed, dispatched], true, "shipping")).toBeUndefined();
    expect(batchStatus(dispatched, "pickup")).toBe("Ready for pickup");
    expect(batchStatus(batch(1, 60, short), "shipping")).toBe("Shortage open");
  });
});
