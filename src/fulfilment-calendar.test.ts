import { describe, expect, it } from "vitest";
import { calendarDate, calendarEntries, daysLate, projectCommitments, shiftDate, weekStart, type CalendarOrder } from "./fulfilment-calendar";

const base: CalendarOrder = {
  id: "order", thread: "thread", title: "Basket order", quantity: 100, originalQuantity: 100,
  originalReady: "2026-12-03", status: "preparing", method: "shipping", hasAmendment: false,
  changeStatuses: [], production: { stage: "making", completed_quantity: 60, ready_date: "2026-12-04" },
  amendments: [], replacements: [], batches: [],
};
const now = new Date("2026-12-05T18:00:00Z");
const event = (id: string, sequence: number, kind: CalendarOrder["batches"][number]["journey_batch_events"][number]["kind"],
  details: Record<string, string | number> = {}, reference_id?: string) =>
  ({ id, sequence, kind, details, reference_id, created_at: "2026-12-04T00:00:00Z" });
const batch = (events: CalendarOrder["batches"][number]["journey_batch_events"]) => ({
  id: "batch", batch_number: 1, first_unit: 1, last_unit: 60, ready_date: "2026-12-03",
  specification: "", specification_version: 0, packed_at: "", note: "", journey_batch_events: events,
});

describe("fulfilment calendar", () => {
  it("handles civil day, week, leap day and year boundaries", () => {
    expect(shiftDate("2024-02-29", 1)).toBe("2024-03-01");
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("2026-12-04", 1)).toBe("2026-12-05");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(calendarDate(new Date("2026-03-08T05:00:00Z"), "America/New_York")).toBe("2026-03-08");
    expect(calendarDate(new Date("2026-03-08T05:00:00Z"), "America/Los_Angeles")).toBe("2026-03-07");
    expect(daysLate("2026-03-07", "2026-03-09")).toBe(2);
  });

  it("uses an active proposal revision and avoids duplicate production units", () => {
    const initial = event("old", 1, "proposal", { date: "2026-12-01" });
    const approved = event("approval", 2, "approve", {}, "old");
    const proposal = event("new", 3, "proposal", { date: "2026-12-05" });
    const order = { ...base, batches: [batch([initial, approved, proposal])] };
    const revised = projectCommitments(order, "UTC");
    expect(revised).toMatchObject([
      { date: "2026-12-03", quantity: 40, status: "In production" },
      { date: "2026-12-05", quantity: 60, state: "proposed", status: "Awaiting buyer approval", action: undefined },
    ]);
    expect(calendarEntries(revised, "overdue", "", "", now, "UTC")).toHaveLength(1);
    const ready = projectCommitments({ ...order, batches: [batch([initial, approved, proposal, event("approved-new", 4, "approve", {}, "new")])] }, "UTC");
    expect(ready[1]).toMatchObject({ date: "2026-12-05", action: { target: "batch-batch-handoff" } });
    expect(calendarEntries(ready, "today", "2026-12-05", "2026-12-05", now, "UTC")).toHaveLength(1);
  });

  it("moves only an accepted schedule range, keeping the packed batch date", () => {
    const order = {...base, scheduleStatus:"proposal_received", batches:[batch([])]};
    expect(projectCommitments(order,"UTC")).toMatchObject([{quantity:40,date:"2026-12-03"},{quantity:60,date:"2026-12-03"}]);
    const amendment = {id:"schedule",request_id:"request",proposal_id:"proposal",version:1,accept_key:"key",
      accepted_at:"2026-12-05",accepted_by:"buyer",completed_at_acceptance:60,effective_quantity:100,
      first_unit:61,last_unit:100,specification:"",ready_date:"2026-12-12",cost_delta_minor:0,currency:"INR",schedule_only:true};
    expect(projectCommitments({...order,amendments:[amendment]},"UTC")).toMatchObject([
      {quantity:40,date:"2026-12-12"},{quantity:60,date:"2026-12-03",status:"Packed"},
    ]);
  });

  it("keeps pickup open until collected and checks the actual end instant", () => {
    const plan = { method: "pickup", pickupStart: "2026-12-05T18:00:00Z", pickupEnd: "2026-12-05T19:00:00Z", destination: "Studio" };
    const events = [event("handoff", 3, "handoff", plan)];
    const order = { ...base, method: "pickup" as const, batches: [batch(events)] };
    const pickup = projectCommitments(order, "Asia/Kolkata").find(({ type }) => type === "Pickup window")!;
    expect(pickup).toMatchObject({ date: "2026-12-05", status: "Ready for pickup", location: "Studio", action: undefined });
    expect(calendarEntries([pickup], "overdue", "", "", now, "Asia/Kolkata")).toEqual([]);
    expect(calendarEntries([pickup], "overdue", "", "", new Date("2026-12-05T19:01:00Z"), "Asia/Kolkata")).toHaveLength(1);
    const collected = projectCommitments({ ...order, batches: [batch([...events, event("receipt", 4, "receipt", { quantity: 60 })])] }, "UTC");
    expect(collected.find(({ type }) => type === "Pickup window")?.state).toBe("done");
  });

  it("distinguishes proposed, accepted and received replacements", () => {
    const proposal = event("replacement", 5, "replacement", { date: "2026-12-01", quantity: 4 });
    const acceptance = event("acceptance", 6, "accept_replacement", {}, "replacement");
    const receipt = event("received", 7, "replacement_receipt", { quantity: 4 }, "acceptance");
    const replacements = (events: typeof proposal[]) => projectCommitments({ ...base, batches: [batch(events)] }, "UTC")
      .find(({ type }) => type.toLowerCase().includes("replacement"));
    expect(replacements([proposal])?.state).toBe("proposed");
    expect(replacements([proposal, acceptance])?.state).toBe("open");
    expect(replacements([proposal, acceptance, receipt])?.state).toBe("done");
    expect(projectCommitments({ ...base, status: "cancelled" }, "UTC")).toEqual([]);
  });
});
