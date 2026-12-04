# Batch readiness and partial delivery

The [Seller fulfilment calendar](SELLER-FULFILMENT-CALENDAR.md) shows scheduled batches and their current handoff status.

See [Orders that need attention](ORDERS-THAT-NEED-ATTENTION.md) to find batches awaiting buyer or maker action.

See [Order detail and delivery status](ORDER-DETAIL-UX-REDESIGN.md) for the receipt summary, batch statuses, next actions and responsive checks.

In a connected order, the maker records cumulative production progress, then opens **Prepare Delivery Batch** under **Batch delivery**. Select a completed range from one current specification allocation and confirm that it has been packed. The first packed batch locks the order terms. Complete any pending amendment before packing.

Send the shipping destination and dispatch date or the pickup location and window for approval. The buyer can approve, decline, or use the order conversation to ask a question. A revised proposal requires fresh approval. Only the maker can dispatch an approved batch or mark it ready for pickup.

The buyer records the actual quantity received. In a 100-unit order with 60 dispatched and 58 received, the order shows two units in open shortage and 40 still awaiting production if only 60 are complete. The maker can propose replacements for the affected batch. The buyer accepts and records replacement receipt separately. Order completion requires receipt of all agreed units.

## Records and access

The migration adds immutable packed batches and append-only batch events. Each batch records its unit range, order and specification versions, packed timestamp and planned ready date. Approval and receipt events reference preceding events in the same batch. These unit ranges are production accounting references.

Reads are restricted to order participants. Mutations go through an authenticated RPC. The RPC locks the thread and order before validating capacity, changes or handoff state. Exact retries return the prior result. A reused key with changed content and a stale proposal reference are rejected.

Existing handoffs, receipts and replacements stay in their current workflow. Batch delivery is available with the connected marketplace configuration and the batch migration applied. Payments, courier integration and changing order allocations after packing are outside this iteration.

## Verification

The disposable database test exercises packing, overlap rejection, approval, replay, cross-account isolation, shortage replacement and completion across two batches. The connected sourcing-project Playwright scenario exercises the maker-to-buyer browser flow and captures a short-receipt screenshot at 390px and 1440px.
