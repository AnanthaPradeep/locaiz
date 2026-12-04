import { describe, expect, it } from "vitest";
import { orderActionHref, orderAttention, type AttentionOrder } from "./order-attention";

const order: AttentionOrder = {
  status: "preparing", method: "shipping", quantity: 100, changeStatuses: [], hasAmendment: false,
  batches: [], replacements: [], production: { stage: "making", completed_quantity: 60 },
};

function batch(number: number, kind: AttentionOrder["batches"][number]["journey_batch_events"][number]["kind"]) {
  return {
    id: `b${number}`, batch_number: number, first_unit: 1, last_unit: 20, specification: "",
    specification_version: 0, ready_date: "", packed_at: "", note: "",
    journey_batch_events: [{ id: `e${number}`, sequence: 1, kind, created_at: "", details: {} }],
  };
}

describe("order attention", () => {
  it("prioritizes receipt and breaks ties by batch number", () => {
    const result = orderAttention({ ...order, batches: [batch(3, "handoff"), batch(1, "proposal"), batch(2, "handoff")] }, "buyer");
    expect(result.filter).toBe("action");
    expect(result.actions.map(({ target }) => target)).toEqual(["batch-b2-receipt", "batch-b3-receipt", "batch-b1-approval"]);
    expect(orderActionHref("buyer", "thread", result.actions[0].target)).toBe("/account/journey?thread=thread&focus=batch-b2-receipt");
  });
  it("respects role and an open change", () => {
    expect(orderAttention(order, "buyer").filter).toBe("waiting");
    expect(orderAttention(order, "seller").actions[0].target).toBe("prepare-delivery-batch");
    expect(orderAttention({ ...order, changeStatuses: ["requested"] }, "seller").actions.some(({ target }) => target === "prepare-delivery-batch")).toBe(false);
  });
  it("handles legacy receipt, shortage, and authoritative completion", () => {
    const legacy = { ...order, status: "ready", method: "pickup" as const, handoff: { ordered_quantity: 100, received_quantity: null } };
    expect(orderAttention(legacy, "buyer").actions[0].target).toBe("legacy-receipt");
    const shortage = { ...legacy, status: "disputed", handoff: { ...legacy.handoff, received_quantity: 98 } };
    expect(orderAttention(shortage, "seller").actions[0].target).toBe("legacy-replacement");
    expect(orderAttention(shortage, "buyer").filter).toBe("all");
    expect(orderAttention({ ...legacy, status: "completed" }, "buyer")).toMatchObject({ filter: "completed", actions: [] });
    expect(orderAttention({ ...legacy, status: "cancelled" }, "buyer").filter).toBe("all");
  });
});
