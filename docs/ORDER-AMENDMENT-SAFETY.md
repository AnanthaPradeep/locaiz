# Order amendment safety

The RPC derives the actor and checks order participation. Only the buyer may request or accept. Only the maker may propose. Both parties can read their shared history under RLS and use the existing conversation for clarifications. Direct table writes are restricted.

Production, delivery, replacement and change actions acquire the conversation thread before the order. Acceptance rechecks the proposal revision, order version, production revision, completed count and handoff state. Completed units, packed orders and handoffs cannot be amended. A retry of the accepted revision returns the existing amendment without recording a second cost change or event.

The amended effective quantity is required at quality check and packing. The handoff stores that quantity, which remains the denominator for receipt and any shortage. Post-handoff renegotiation, physical unit tracing and payments are outside V1.
