# Sourcing Project Decisions

Open My Buying Journey, choose Sourcing Projects and open a submitted project. Use Maker Decision or Choose for Project in the existing supplier comparison. Save a private reason and an exact quote revision, then review and explicitly confirm it. Optional reasons accept up to 1,000 plain-text characters.

The database resolves the browser project ID through the authenticated buyer's RFQ submission. One active record per RFQ is stored in `journey_project_decisions`. Authenticated buyers can read only their own rows. Saving a decision does not change the supplier conversation or publish an event. The note stays in the buyer-owned record, separate from RFQs, messages, supplier events and order terms. Confirmed revisions have an append-only audit row without the private reason.

Previously saved decisions restore their project name and RFQ on another authenticated device. Unsubmitted drafts and submitted projects without a decision still use the V1 browser project list. Public Demo Mode supports project drafting and RFQ review. Real supplier quotations, decisions and handoffs require a connected build.

See [revision safety](PROJECT-QUOTE-REVISION-SAFETY.md) and [handoff](PROJECT-ORDER-HANDOFF.md).
