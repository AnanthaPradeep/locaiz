# Maker-Initiated Schedule Change

From a connected seller order, open **Order changes → Propose Schedule Change**. Select one contiguous eligible production range, enter the quantity, new ready date and reason, and review the affected units before sending. Completed units, packed ranges and legacy whole-order handoffs remain outside the proposal. The existing open-request limit applies to both sides.

The buyer opens **Review schedule change** from the order or buying activity. The review shows the recorded agreed date, proposed date, affected units, specification and packed batches. The buyer can accept, decline or ask for clarification. The maker can revise in the same request. The request and all revisions remain in order history. No price, quantity or specification is changed.

Acceptance checks the exact latest revision, production state, effective order version and eligible range under the existing thread and order locks. A production update that makes the proposal stale requires a new revision. An identical acceptance retry returns the prior amendment. The packed-batch guard permits only a separately validated schedule-only amendment outside protected ranges. Existing buyers' general change requests still use the original workflow.

The effective allocation carries the accepted readiness date into Calendar and Workload. An operational estimate does not replace a recorded agreed date. Legacy orders without an agreed date still use the recorded estimate as a planning fallback. Capacity warnings update through the existing weekly workload calculation. Packed batch dates and delivery approvals remain intact.

Connected CI verifies stale and duplicate approval, private participant access, clarification, unchanged packed history and the move between workload weeks. Public GitHub Pages runs in Demo Mode. Apply the additive migration before enabling the connected workflow.
