# Recently viewed products

Opening a Shop product detail page from the demo catalogue adds its stable ID to the front of the browser history. The history keeps eight unique IDs. Revisiting a product moves it to the front. Variants share the same ID. Quick View and cart actions leave the history alone.

Home resolves IDs against the current Shop catalogue and uses the existing product carousel, arrow controls and scrollbar. Missing products are omitted and an empty history hides the section. Stock and pricing are read from the current catalogue. The section appears after Trending Finds.

The existing Zustand persistence key stays in place. Legacy history belongs to the signed-out browser profile. Signed-in accounts have separate local history, and account changes do not import guest history. If browser storage is unavailable, the history lasts for the current session in memory. Browsing history stays on the device.

Clear history removes the active profile's list and returns keyboard focus to Trending Finds. Cart, wishlist and other preferences remain available. The feature covers the sample Shop catalogue in Demo Mode and the same sample listings in connected builds.

Unit tests cover limits, deduplication, old values, account isolation and catalogue filtering. Playwright covers PDP navigation, restoring a persisted browser context, clearing only history, malformed data, and mobile and desktop carousel controls.
