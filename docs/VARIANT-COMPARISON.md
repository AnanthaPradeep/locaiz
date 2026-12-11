# Compare variants

Open Compare variants on a product with at least two variants. The dialog starts with the PDP selection and a distinct alternative. Products with more options expose two selectors. Close or press Escape to return without changing selection. Choosing a column updates the existing PDP selector and returns focus to it.

Demo prices and stock come from the selected retail fixtures. Connected prices come from published offers queried by exact SKU. The dialog computes a numeric difference only for single priced offers with matching supplier, currency, method and MOQ, without tiered or custom terms. Multiple offers and unconfirmed prices are labelled. Only scalar supplier-provided specifications appear as variant differences.

Connected stock uses the same buyer-safe variant availability query as the PDP, refreshed on open. Eligible restock actions reuse existing subscriptions. Supplier enquiries link to the exact variant. Choosing an option does not make a purchase, submit an enquiry or subscribe to an alert.

Playwright checks desktop and 390 px mobile, selection and focus recovery, exact-SKU availability, mixed offer states and restock handoff in disposable CI. Unit tests cover ordering, missing attributes and price comparability.

See [Compare buying offers](OFFER-COMPARISON.md) for exact-variant offer terms and quantity-aware enquiries.

See [In the Box & What You Need](PRODUCT-BOX-CONTENTS.md) for exact-variant package details and offer-specific bundles.
