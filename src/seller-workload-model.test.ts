import { describe, expect, it } from "vitest";
import type { CalendarOrder } from "./fulfilment-calendar";
import type { DeliveryBatch } from "./batch-delivery";
import { capacityFor, pendingWorkload } from "./seller-workload-model";

const order: CalendarOrder = {
  id: "order", thread: "thread", title: "Baskets", status: "preparing", method: "shipping",
  originalQuantity: 65, quantity: 65, originalReady: "2026-12-08", quoteId: "quote",
  hasAmendment: false, amendments: [], batches: [], changeStatuses: [], replacements: [],
};
const batch: DeliveryBatch = {id: "batch", batch_number: 1, first_unit: 1, last_unit: 20,
  specification: "Natural weave", specification_version: 0, ready_date: "2026-12-08",
  packed_at: "2026-12-07T12:00:00Z", note: "", journey_batch_events: []};

describe("weekly seller workload", () => {
  it("counts overlapping completed and packed units once", () => {
    const setup = {...order, production: {stage: "making", completed_quantity: 20, ready_date: null},
      batches: [batch, {...batch, id: "second", batch_number: 2, first_unit: 19}]};
    const items = pendingWorkload([setup, {...order, status: "cancelled"}, {...order, status: "completed"}],
      new Map(), new Map([["quote", "baskets"]]), []);
    expect(capacityFor(items, "baskets", "2026-12-07", 60, 30)).toMatchObject({
      pending: 45, available: 15, overbooked: 0, projected: 15, additionalOverage: 15,
    });
    expect(capacityFor(items, "baskets", "2026-12-07", 35, 30)).toMatchObject({
      pending: 45, available: 0, overbooked: 10, projected: 40, additionalOverage: 30,
    });
  });

  it("separates classified allocation ranges and date weeks", () => {
    const items = pendingWorkload([order], new Map(), new Map([["quote", "baskets"]]),
      [{order_id: "order", first_unit: 1, last_unit: 40, group_id: "textiles", updated_at: "2026-12-01T10:00:00Z"}]);
    expect(capacityFor(items, "baskets", "2026-12-07", 0)).toMatchObject({pending: 25, available: 0, overbooked: 25});
    expect(capacityFor(items, "textiles", "2026-12-07", null)).toMatchObject({pending: 40, available: null, overbooked: null});
    expect(capacityFor(items, "baskets", "2026-12-14", 60)).toMatchObject({pending: 0, available: 60});
  });

  it("does not put missing dates into a week and flags unclassified work", () => {
    const items = pendingWorkload([{...order, originalReady: null}], new Map(), new Map(), []);
    expect(items[0]).toMatchObject({week: null, pending: 65});
    expect(capacityFor(items, "baskets", "2026-12-07", 60)).toMatchObject({pending: 0, incomplete: true});
  });

  it("uses the approved amendment ready date for the remaining allocation", () => {
    const amendment = {id: "amendment", request_id: "request", proposal_id: "proposal",
      version: 1, first_unit: 1, last_unit: 65, ready_date: "2026-12-15",
      effective_quantity: 65, completed_at_acceptance: 0, specification: "New weave", accepted_at: "",
      accepted_by: "", cost_delta_minor: 0, currency: "INR"};
    const items = pendingWorkload([{...order, amendments: [amendment]}], new Map(), new Map([["quote","baskets"]]), []);
    expect(items.map(({week, pending}) => [week, pending])).toEqual([["2026-12-14", 65]]);
  });
});
