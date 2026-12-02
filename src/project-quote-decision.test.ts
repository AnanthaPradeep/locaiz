import { describe, expect, it } from "vitest";
import { decisionInput, projectQuoteTerms, quoteAvailability, type DecisionMaker, type DecisionQuote } from "./project-quote-decision";

const thread = "43c4e71f-0dc9-41d0-b289-85adecc66bab";
const quoteId = "9ba5b5d1-8640-4f9c-8d0e-b87342934c71";
const now = new Date("2026-12-02T12:00:00Z");
const quote: DecisionQuote = {
  id: quoteId, thread_id: thread, revision: 1, currency: "USD", unit_minor: 500, moq: 5,
  tiers: [{ quantity: 5, minor: 450 }, { quantity: 10, minor: 400 }],
  shipping_minor: 100, tax_minor: 0, duties_minor: 0, other_minor: 0, production_days: 3, transit_days: 2,
  delivery_supported: true, method: "shipping", expires_at: "2026-12-08T12:00:00Z",
  custom_terms: "Sample quote (separate from bulk)\nSample cost (minor units): 200\nSample lead time (days): 3\nSample delivery: Pickup",
};
const maker: DecisionMaker = {
  id: thread, business_id: thread, invite_state: "accepted", quote_state: "submitted",
  latest_quote: quoteId, selected_quote: null, confirmed_quote: null,
  sourcing_businesses: { name: "Maker", published: true, trust_state: "verified" },
};

describe("sourcing project decisions", () => {
  it("requires an exact quote identity, a positive revision and a bounded private note", () => {
    const valid = { project: thread, thread, quote: quoteId, revision: 1, name: "Baskets", reason: " Sample fits. " };
    expect(decisionInput.parse(valid).reason).toBe("Sample fits.");
    expect(decisionInput.safeParse({ ...valid, revision: 0 }).success).toBe(false);
    expect(decisionInput.safeParse({ ...valid, reason: "a".repeat(1001) }).success).toBe(false);
    expect(decisionInput.safeParse({ ...valid, quote: "revised" }).success).toBe(false);
  });

  it("distinguishes current, revised, expired, unavailable, withdrawn and declined offers", () => {
    expect(quoteAvailability(maker, quote, +now)).toBe("Current and available");
    expect(quoteAvailability(maker, { ...quote, brief_revision_id: thread }, +now, quoteId)).toBe("Updated quote needed");
    expect(quoteAvailability({ ...maker, latest_quote: thread }, quote, +now)).toBe("Quote revised");
    expect(quoteAvailability(maker, { ...quote, expires_at: now.toISOString() }, +now)).toBe("Quote expired");
    expect(quoteAvailability({ ...maker, id: quoteId }, quote, +now)).toBe("Unavailable");
    expect(quoteAvailability({ ...maker, sourcing_businesses: null }, quote, +now)).toBe("Unavailable");
    expect(quoteAvailability({ ...maker, quote_state: "withdrawn" }, quote, +now)).toBe("Quote withdrawn");
    expect(quoteAvailability({ ...maker, quote_state: "declined" }, quote, +now)).toBe("Quote declined");
  });

  it("preserves quoted tiers, currency amounts and separate sample terms", () => {
    const requirement = { id: thread, title: "Baskets", quantity: 10, unit: "sets", destination: "Chennai", deadline: null, specifications: "", custom: false };
    const { cost, sample } = projectQuoteTerms(quote, requirement, now);
    expect(cost).toMatchObject({ unit: 400, subtotal: 4000, total: 4100, estimate: 5 });
    expect(sample).toMatchObject({ cost: "200", lead: "3", delivery: "Pickup" });
    expect(projectQuoteTerms(quote, { ...requirement, quantity: 5 }, now).cost.unit).toBe(450);
    expect(projectQuoteTerms({ ...quote, shipping_minor: null }, requirement, now).cost.total).toBeUndefined();
  });
});
