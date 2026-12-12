# Recently viewed products

Opening an available Shop product page adds its stable ID to the front of browser history. This covers the demo catalogue and published marketplace products. The history keeps eight unique IDs. Revisiting a product moves it to the front. Variants share the same ID. Quick View, cart actions and unavailable product or variant pages leave the history alone.

Home, product detail pages and Account → Recently viewed use the same profile history. Home and product detail pages use the existing product carousel and hide the section when it is empty. A product detail page omits the open product and keeps other viewed items in their original order, including products that also appear in a recommendation. Demo cards read current catalogue data. Published cards read current public product names and media and omit unavailable listings.

The existing Zustand persistence key stays in place. Legacy history belongs to the signed-out browser profile. Signed-in accounts have separate local history, and account changes do not import guest history. If browser storage is unavailable, the history lasts for the current session in memory. Browsing history stays on the device.

Clear history removes the active profile's list from Home or Account and keeps cart, wishlist and other preferences. Home moves keyboard focus to Trending Finds. Account keeps focus in the history section.

Unit tests cover limits, deduplication, old values, account isolation and catalogue filtering. Playwright covers exact PDP visits, unavailable links, history from both catalogues, account switches, refresh, clearing history, malformed data, and mobile and desktop carousel controls.
