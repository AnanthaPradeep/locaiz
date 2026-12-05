# Capacity Impact Review

In a connected seller conversation with a currently selected quote, choose **Confirm quoted terms**. Review the exact revision, buyer quantity, proposed production date, and current workload. A warning requires acknowledgement, then **Confirm Existing Terms** continues the existing flow. **Revise Quote** opens the existing form for a new revision the buyer can select. The buyer sees proposed date changes in the quote revision summary.

The dashboard and the review share the database's pending workload projection. It reads confirmed and preparing orders, applies accepted quantity and date changes, and excludes the union of completed and packed units. Missing group, date, or capacity remains visible. No capacity is reserved by review or seller confirmation. Only explicit order creation adds a production obligation.

The review RPC checks seller membership and the exact selected, current, unexpired revision. It stores a private, seller-bound token with a 15-minute lifetime. Confirmation serializes against workload writes for the same business and compares the canonical reviewed state with the latest database state. Changed data requires a new review. Existing confirmation transitions and the existing buyer notification remain authoritative. A repeated successful request for the same review and request key returns the existing confirmation.

Capacity totals and review records stay seller-only. Public Pages runs in Demo Mode. The migration is exercised in disposable Supabase CI and must be applied before using the feature on a connected backend.
