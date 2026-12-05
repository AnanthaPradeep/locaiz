# Buyer Delivery Plan and Deadline Alerts

Open **My Buying Journey → Delivery Plan** to view active or completed orders. Each order separates received, outstanding and at-risk quantities. Production readiness uses the agreed allocation date. Shipping prefers the recorded handoff ETA, then approved dispatch plus quoted transit, then readiness plus quoted transit. Unknown transit remains unknown. Pickup uses the agreed window rather than a shipping estimate. Deadline comparisons use the offset recorded on a batch pickup window and UTC for legacy pickup timestamps. The displayed time uses the viewer's timezone.

Schedule approval shows affected units and compares arrival estimates using quoted calendar-day transit. Opening the review leaves the agreed schedule in force. The buyer may discuss partial delivery from the conversation or accept the exact maker revision through the existing approval checks.

The database generates buyer-only alerts from authoritative order, amendment, batch and receipt changes. A private ledger tracks previously alerted logical ranges, so repeated calls and packing the same affected units do not send duplicate alerts. A known resolution or receipt clears the corresponding range. Missing forecasts preserve the previous alert identity until there is evidence the risk resolved. Notifications link to the order's current Delivery Plan.

The public route runs in Demo Mode. Connected deployments require the additive migration. The plan reports an elapsed deadline when opened, with no scheduled background monitoring or courier integration. Existing orders gain transition alerts on subsequent authoritative changes.
