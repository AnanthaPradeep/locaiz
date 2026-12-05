# Seller fulfilment calendar

For weekly production limits and quote availability, open [Workload & Capacity](SELLER-WORKLOAD.md).

In a connected marketplace, open Seller Studio and select **Calendar**. The active business selection also applies to this view. Today and week group commitments by calendar date. Weeks start Monday. Overdue shows unfinished confirmed commitments after their date or pickup window. The browser timezone is displayed and used for timestamps. SQL dates retain their calendar day. Undated open work appears under **Needs scheduling**.

Readiness uses the agreed date for each allocation, including buyer-approved schedule changes. For legacy orders without an agreed date, the calendar uses the recorded production estimate. Packed units are removed from the outstanding production quantities. Batch dispatch uses the current proposal or its matching approval. Superseded proposals are ignored. Unapproved dispatch and replacement proposals are informational. A pickup keeps its agreed start, end and location, and shows whether it has been marked ready or collected. Legacy handoffs and replacements use their recorded dates and states.

The agenda reads the selected business through the existing order policies. It pages by order ID across active orders and includes recently updated completed orders for the selected history range. The date window is applied to commitments after projection because deadlines live across multiple related records. The query reads lifecycle events, production, amendments and handoffs, without reading conversation history. Queries are scoped by user, business, view, range and timezone, and refresh every 15 seconds or after order mutations.

Action links use the same eligibility rules and form destinations as Orders. A link opens a form for review, and the order validates that the action is still available. The calendar makes no changes to orders or schedules. The public Pages demo has no authenticated seller data.

Unit tests cover date boundaries, timezones, proposal revisions, quantity accounting, pickup windows, and replacement status. Connected browser coverage checks business switching, pending approval, dispatch focus and refresh, and the mobile agenda.
