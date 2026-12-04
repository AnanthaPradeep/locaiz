# Order detail and delivery status

The [Seller fulfilment calendar](SELLER-FULFILMENT-CALENDAR.md) links to the same authorised forms.

The [Orders view](ORDERS-THAT-NEED-ATTENTION.md) links straight to eligible buyer and maker forms using the same batch action rules.

The order panel opens with its reference, requirement title and fulfilment state. Receipt progress uses the effective order quantity and the existing batch receipt calculation. A native progress bar gives the received and outstanding quantities a screen-reader label. Nonzero pending quantities distinguish unfinished production, packing, approval, handoff, receipt and batch shortages.

The next action points to the original form and moves keyboard focus there. Buyer receipt and handoff approval take precedence over replacement and shortage review. Maker handoff, approval request and replacement take precedence over packing and production. Each batch still has its own controls. Specification details and event history can be expanded on demand.

Existing single handoffs use their recorded quantity and original forms. Delivery lookup failures show a retry affordance. Project links retain the existing order, delivery and production anchors.

The earlier mobile capture showed a partial skip link. The old fixed link was moved offscreen with a transform. The updated link is clipped while unfocused and remains in the tab order. Keyboard focus reveals the link, and Enter focuses the content without replacing the hash route. Playwright checks the keyboard path at 390px and 1440px. Connected CI captures buyer and maker screenshots and checks the batch panel at widths from 320px to 1920px.
