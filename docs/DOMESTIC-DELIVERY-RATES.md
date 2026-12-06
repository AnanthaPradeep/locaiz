# Domestic delivery rates

In **Seller Studio**, open a product's pricing editor and expand **Domestic Delivery Charges** for the published variant offer. Set a city and state or an Indian PIN, the inclusive quantity range, delivery fee in paise, tax treatment, confirmed extra tax if applicable, and any other mandatory charges. Enter zero only when confirmed, and leave other charges blank when unknown. The currency is fixed to INR. An empty effective time starts the rate immediately, and an expiry is optional.

**Revise charge** links the replacement to the old rate and withdraws the old rate atomically. A replacement scheduled for later introduces a gap until its effective time. **Withdraw charge** stops a rate from appearing in current lookups. Previously saved snapshots remain readable.

Migration `20261206123320_domestic_offer_delivery_rates.sql` adds a rate table with supplier, offer, destination, quantity band, fees, tax treatment, effective and expiry timestamps, revision linkage and actor. The database checks that the caller can manage the owning catalogue and that the offer is published, INR-denominated and has domestic Indian shipping from a verified Indian supplier. It prevents overlapping windows for the same destination and quantity and serialises writes on the offer.

Authenticated catalogue managers can read their rates under RLS. Public lookups project only matching terms for eligible published offers, up to three offers per request. Save and enquiry RPCs recheck current server terms and preserve buyer-only saved offer history under the existing RLS. The migration adds nullable delivery fields to saved offers and RFQs, with existing records readable as before.
