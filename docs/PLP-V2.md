# PLP V2 — Product cards and buying options

Shop and product search use the full shared card. Home, recommendations and Recently Viewed use its compact presentation. One native product link covers the card surface. Variant controls, rating links, wishlist, Compare, Quick View and purchases keep their own interactive targets.

The card shows the lowest comparable retail price before a multi-variant selection. After selection it uses the exact SKU for price, media, stock, the PDP, and the cart. Quick View starts with that selection and updates the card when its selector changes. Choices are kept in the current Shop screen while results are filtered or paged. Cart additions use the validated store action and add one unit.

The demo headphones reuse the labelled PDP sample reviews. Connected listings group canonical product IDs within each bounded server page. The results count remains an offer count. Ratings use the published product-only review projection and one cached aggregate request for the IDs on the current page. A single offer can hand off the exact supplier, variant, offer and MOQ. Where multiple offers match, the card opens the product buying options.

Retail restock and nearby links reuse existing eligibility and variant routes. Custom orders require a compatible offer. The demo CNC router opens the existing product enquiry with the product name because its Shop entry has no linked supplier offer. Public demo images use the selected variant photo when available. Connected media is currently attached at product level.

Search, category, filters, sort, page and view remain in the hash route. Browser Back restores Shop and Search scroll from the previous history entry. New navigation starts at the top.
