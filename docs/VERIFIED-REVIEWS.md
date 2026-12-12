# Verified reviews

The rating, count and five-star breakdown use published, verified product reviews for the exact catalogue product across its suppliers. Supplier storefront reviews use their own business scope. The first page shows up to ten entries. Selecting a star filters on the server. More reviews continue in newest-first order using the creation time and review ID together as the cursor.

The public review projection includes the purchased variant name when a completed order's product and variant match. It exposes no buyer identifiers or order details. Existing review eligibility, moderation and report actions apply. Failed requests offer a retry, and empty listings show an honest empty state.

Connected environments require the `20261212092738_pdp_verified_review_overview.sql` migration before using this UI. The disposable CI fixture includes two suppliers, multiple ratings, and pending and hidden reviews. No fixture reviews ship with the demo catalogue.
