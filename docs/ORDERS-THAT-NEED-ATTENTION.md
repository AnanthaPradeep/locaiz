# Orders that need attention

For date-based seller planning, see the [Seller fulfilment calendar](SELLER-FULFILMENT-CALENDAR.md).

Buyers open **My Buying Journey → Orders**. Makers open **Seller Studio → Orders** and choose an active business. The activity timeline remains a record of past events. The Orders view shows current state and actions.

The view loads 20 orders at a time through one participant-scoped Data API request. Buyer requests include the current buyer ID, and maker requests include the selected authorised business. Existing row-level policies apply. The projection uses the latest recorded production revision and amendment, open changes, batch events, and legacy handoff and replacement records. Filters and counts apply to the current page. A filter can be empty even when a later page contains matches.

The shared batch selector prioritises buyer receipt, handoff review, replacement review, replacement receipt, and shortage review. For makers it prioritises approved dispatch or pickup, shortage replacement, and handoff proposals. Packing and production use the existing eligibility rules. Ties within an order use batch number and stable ID. The selected filter orders its current page by priority and recent recorded activity. Completed requires the recorded order state. Cancelled orders remain available under All Orders, and legacy disputes can surface an existing replacement action.

Each order appears once. Its first task is the primary link and the additional count represents the remaining eligible actions. A link opens the authorised conversation with a `focus` query parameter. The detail screen waits for current data, verifies eligibility against the loaded order, and focuses the original form. A stale link opens the current order with an explanatory message. Navigation does not submit actions. Order writes invalidate marketplace queries and the list polls for changes from other sessions.

Demo Mode explains that Orders needs a connected marketplace and offers the demo catalogue. Connected CI seeds ten buyer orders and exercises filtering, multi-batch consolidation, account isolation, recovery, seller business switching and exact form navigation. It captures mobile and desktop views in the existing responsive artifact.
