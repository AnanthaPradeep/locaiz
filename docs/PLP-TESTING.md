# PLP testing

Run node scripts/audit-catalogue.mjs with Node 22 to validate product counts, identifiers, category counts, WebP headers, file size and SHA-256 uniqueness. Review the image contact sheet and sources in PRODUCT-IMAGE-SOURCES.md.

Run npm scripts for lint, typecheck, unit tests, production build and Playwright. The catalogue suite checks the five-page sequence, all fifty asset responses, quote-only PDP, multi-category filtering and URL persistence. Existing suites cover responsive layouts, cart, wishlist and authenticated stock isolation in CI.

`e2e/plp-v2.spec.ts` covers exact card-to-PDP and Quick View selections, cart and stock actions, history restoration, and a nine-viewport light/dark matrix with grid and list screenshots. The connected case checks canonical grouping, one batched rating lookup and supplier enquiry parameters. Disposable Supabase CI compares the batch aggregate with the PDP review scope.
