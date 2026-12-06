# Saved buying offers

In connected mode, open Compare offers on a published product and select Save offer. Review current server terms before confirming. Signed-out buyers return to the same offer and requested quantity after sign-in. Opening the review never saves or sends anything automatically.

My Buying Journey links to Saved Offers. On open, the page checks a page of up to ten current offers in one request. Expand a saved entry for a fresh term-by-term comparison at the original requested quantity. A network error leaves history readable and disables the current-offer enquiry. Expired, unpublished, deleted and mismatched offers preserve history. Compare current offers opens the original SKU and quantity when at least two offers remain.

The server records the current offer snapshot, price tiers, applied unit price, items subtotal and save date. Repeating a save at the same quantity keeps the first snapshot. An explicit replacement at a different quantity archives the earlier row and creates a new snapshot. Remove deletes the selected active save without changing the source offer. Account ownership is enforced by RLS and only the save RPC creates snapshots.

An enquiry uses the exact live supplier and offer. The form reviews current price, MOQ and fulfilment, submitting the reviewed version to the existing exact-offer boundary. Changed terms must be reviewed again. Below-MOQ requests remain negotiations for the quantity the buyer entered. No saved price commits a supplier or reserves stock.

Public GitHub Pages serves Demo Mode with offer comparison. Account-backed saved offers require the connected database migration. Disposable CI verifies server snapshots, account isolation, stale terms, mobile review, and exact enquiry continuation.

[Delivery-aware saves](LANDED-COST-COMPARISON.md) capture the selected domestic destination and authoritative terms. The same quantity at a different destination prompts for explicit replacement.
