# Variant restock alerts

Connected buyers can follow one sold-out retail variant from its product page. Sign in, return to the product, and confirm the subscription. The existing Account Notifications page lists active alerts and historical restocks, with cancel and mark-as-read actions. Product links include the exact SKU and fetch current availability again. The page retains the selected SKU if stock has subsequently sold out.

Eligible inventory comes from the seller-managed market_inventory row. The listing and an owner-operated retail offer must be published, the seller must be visible, the offer must be priced and current, MOQ must be one, and the offer must support standard retail rather than custom ordering. Inventory is authoritative until the seller replaces it or the listing/offer becomes ineligible. V1 has no time-based expiration for quantity records. Missing inventory and quote-only offers retain supplier enquiry. Connected offers use existing enquiry actions.

In the public Pages build, select Gift packaging on the Walnut Globe Table Lamp. Save the visibly labelled demo alert, then use the simulation control to generate one local inbox item. Reset clears that browser's simulation. The connected inbox and sample cart are independent of simulated stock. V1 delivers in-app alerts only.

See [Inventory events](RESTOCK-INVENTORY-EVENTS.md) for access controls, locking, and verification.

See [PDP V3](PDP-V3.md) for the current product presentation and [responsive QA](PRODUCT-DETAIL-RESPONSIVE-QA.md).

See [Compare variants](VARIANT-COMPARISON.md) for same-product price, stock, and buying options.

[Share This Variant](SHARE-THIS-VARIANT.md) uses the same product and SKU route. Public shares leave out the notification state and check availability when the recipient opens the link.
