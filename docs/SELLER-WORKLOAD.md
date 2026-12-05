# Seller Workload & Capacity

See [Capacity Impact Review](QUOTE-CAPACITY-REVIEW.md) for the seller's fresh capacity check before confirming a selected quote.

In connected Seller Studio, select a business and open **Workload** next to Calendar. Choose a production group and a Monday–Sunday week. Capacity is manual per week and group. Zero represents an explicit limit. Missing capacity displays **Capacity not set**. A group can be renamed or made inactive while its mappings and past settings remain available.

Owners and managers configure capacity, classify owned catalogue products and classify unassigned confirmed allocations. Catalogue members can read capacity and prepare quotes. Capacity limits, allocation mappings and the workload breakdown are seller operations. The migration enforces business membership and same-business foreign keys. Setup changes capture the last editor and timestamp.

The workload reads confirmed and preparing orders. It uses existing effective allocations and ready dates and excludes the union of completed and packed ranges. It does not count enquiries, draft quotes, unaccepted quotes, replacement records, or completed orders. Explicit product mapping takes priority over allocation mapping and the confirmed quote's private group. When an allocation mapping is subdivided later, its existing unit range remains mapped. New uncovered ranges appear under **Needs Classification**. Undated quantities appear under **Unscheduled** and reduce confidence in available totals.

The quote form uses the requested quantity and selected group's confirmed workload. It previews availability when the group and proposed production-ready date are selected. Over-capacity warnings remain advisory, and a later week is suggested only when a configured limit has sufficient space. The proposed date is an optional structured quote term and displays in quote revisions. The confirmed order's existing schedule remains authoritative. Saving or sending a quote never reserves capacity. Eligible confirmed orders link to the existing batch form.

Apply the additive Seller Workload migration before using the feature with a connected backend. GitHub Pages runs in public Demo Mode. CI applies migrations to a disposable Supabase instance and verifies business isolation, capacity arithmetic, a non-blocking quote submission and responsive rendering. Unit tests cover packed overlap, amendments, group isolation and missing capacity or dates.

V1 measures pending work against the effective ready-date week. It does not model day-by-day machine or labour schedules, configure recurring capacity defaults, or reserve capacity during quoting.
