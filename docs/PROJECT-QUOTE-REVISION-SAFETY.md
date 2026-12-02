# Project Quote Revision Safety

The project shows the saved revision alongside its successor and marks changes in price, MOQ, fees, timing, delivery and sample terms. A revised, withdrawn or expired quote cannot be confirmed. The buyer explicitly adopts and saves a current revision before reviewing it again. Prices use the quote currency and applicable quantity tier. A total displays when fees and delivery are fully quoted.

Confirmation resolves the buyer-owned RFQ, locks its supplier threads in stable order, rechecks the current revision and expiry, and uses the existing quote-selection action in the same transaction as the decision and audit write. A retry of an already confirmed revision returns the same RFQ without an additional selection event. The thread and order triggers prevent a competing award or order while the decision is active.

Disposable database tests check note privacy, ownership, exact quote association, stale revision rejection, duplicate confirmation, the competing-selection guard and sample approval before order creation. Connected Playwright covers the comparison handoff, quote changes and the selected order.
