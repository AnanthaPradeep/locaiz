# Compare landed cost by delivery location

Open **Compare offers** on a PDP and keep the variant, requested quantity and selected offers while changing **Deliver to · India**. Enter an Indian PIN or both city and state. A matching PIN rate takes priority over an explicit city and state rate. A PIN without a match can use a city rate only if the buyer also supplied that exact city and state.

The comparison shows the item subtotal at the existing published quantity tier, delivery charge, tax treatment, other mandatory charges and any confirmed delivered total in the offer currency. For example, ₹5,500 in items and ₹450 in delivery produce ₹5,950 when taxes are included and the seller explicitly confirms no other mandatory charges. A ₹5,200 items subtotal with delivery pending stays incomplete. Comparisons preserve supplier order and never convert currencies.

**Collect from supplier** shows the listed pickup point and item subtotal, with collection times and charges subject to confirmation. The delivery-price lookup does not reserve stock or guarantee delivery. Cross-border duties, carrier rates, automatic tax calculation, booking and payments are outside this domestic flow.

**Request delivery quote** opens the existing enquiry for the same offer, supplier, variant, quantity and destination. The buyer submits explicitly. The connected server checks current terms on submission and prompts for another review after a change. Drafts retain the selected destination and delivery method.

Saved Offers capture the published delivery terms for the destination and quantity at save time. Recheck compares current terms with the historical snapshot. Switching the saved destination takes explicit replacement. Older records show when a location was never recorded and can check a new location without changing the original record.

GitHub Pages Demo Mode supports location and pickup comparison with pending quotes. Connected mode uses the [authorised delivery rate workflow](DOMESTIC-DELIVERY-RATES.md). Automated coverage runs against the demo and a disposable connected CI environment.
