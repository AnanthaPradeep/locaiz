import { z } from "zod";
import { evaluateQuote } from "./quote-evaluation";
import { splitSampleQuote } from "./craft-brief";

export const decisionInput = z.object({
  project: z.uuid(),
  thread: z.uuid(),
  quote: z.uuid(),
  revision: z.number().int().positive(),
  name: z.string().trim().min(1).max(80),
  reason: z.string().trim().max(1000),
});

export type Decision = {
  project_name: string;
  thread_id: string;
  quote_id: string;
  quote_revision: number;
  private_reason: string;
  updated_at: string;
  confirmed_at: string | null;
};

export type DecisionQuote = {
  proposed_ready_date?: string | null;
  brief_revision_id?: string;
  id: string; thread_id: string; revision: number; currency: string; unit_minor: number; moq: number;
  tiers: { quantity: number; minor: number }[]; shipping_minor: number | null; tax_minor: number | null;
  duties_minor: number | null; other_minor: number | null; production_days: number; transit_days: number | null;
  delivery_supported: boolean; method: "pickup" | "shipping"; custom_terms: string; expires_at: string;
};

export type DecisionMaker = {
  id: string; business_id: string; invite_state: string; quote_state: string;
  latest_quote: string | null; selected_quote: string | null; confirmed_quote: string | null;
  sourcing_businesses: { name: string; published: boolean; trust_state: string } | null;
  journey_orders?: { id: string } | null;
  journey_samples?: { id: string }[];
};

export type DecisionRequirement = {
  id: string; title: string; quantity: number; unit: string; destination: string; deadline: string | null;
  specifications: string; custom: boolean;
};

export function quoteAvailability(maker: DecisionMaker, quote: DecisionQuote, now: number, currentBrief?: string) {
  if (maker.id !== quote.thread_id) return "Unavailable";
  if (maker.quote_state === "withdrawn") return "Quote withdrawn";
  if (maker.quote_state === "declined") return "Quote declined";
  if (currentBrief && quote.brief_revision_id !== currentBrief) return "Updated quote needed";
  if (maker.latest_quote !== quote.id) return "Quote revised";
  if (Date.parse(quote.expires_at) <= now) return "Quote expired";
  if (maker.invite_state !== "accepted" || !["submitted", "revised", "under_discussion", "selected", "confirmed"].includes(maker.quote_state)
    || !maker.sourcing_businesses?.published || maker.sourcing_businesses.trust_state !== "verified") return "Unavailable";
  return "Current and available";
}

export function projectQuoteTerms(quote: DecisionQuote, requirement: DecisionRequirement, now: Date) {
  return {
    sample: splitSampleQuote(quote.custom_terms),
    cost: evaluateQuote({
      id: quote.id, revision: quote.revision, supplier: "", role: "", location: "",
      currency: quote.currency, unit: requirement.unit, moq: quote.moq,
      tiers: [...quote.tiers, { quantity: quote.moq, minor: quote.unit_minor }],
      destinations: quote.delivery_supported ? [requirement.destination] : [],
      fees: { Shipping: quote.shipping_minor ?? "pending", Tax: quote.tax_minor ?? "pending",
        Duties: quote.duties_minor ?? "pending", Other: quote.other_minor ?? "pending",
        Packaging: "not applicable", Insurance: "not applicable" },
      lead: quote.production_days, transit: quote.method === "pickup" ? 0 : quote.transit_days ?? undefined,
      validUntil: quote.expires_at, custom: !!quote.custom_terms.trim(),
    }, { ...requirement, deadline: requirement.deadline ?? undefined }, now),
  };
}
