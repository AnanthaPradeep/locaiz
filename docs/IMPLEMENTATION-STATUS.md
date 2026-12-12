# Implementation status

[PLP V2](PLP-V2.md) adds exact-variant cards, compact ratings, buying actions and return-to-results scroll restoration to Shop. Connected cards group the visible offers by product and batch published review summaries.

Product ratings use a compact stars-and-score row with the review count in parentheses on the next line. Screen readers announce the full rating and count.

[PDP V4](PDP-V4.md) adds connected verified-review summaries with rating filters and a variant-aware demo cart confirmation. The connected review migration and fixtures run in disposable Supabase CI.

Studio Wireless Headphones in the demo catalogue includes a labelled sample rating and review section with a breakdown, filtering and View More. The preview is scoped to that demo product.

[Share This Variant](SHARE-THIS-VARIANT.md) opens the exact public SKU in demo and connected PDPs. The link uses the current product and variant only. Price, stock and recovery actions are resolved when it opens.

## Seller fulfilment calendar

Seller Studio includes a read-only agenda for production estimates, dispatch proposals and approvals, pickup windows and replacements. See [Seller fulfilment calendar](SELLER-FULFILMENT-CALENDAR.md).

Seller Studio Workload adds business-owned production groups, weekly capacity settings, confirmed production load and non-blocking quote previews. See [Seller workload](SELLER-WORKLOAD.md).

Selected quotes require a [seller-only capacity review](QUOTE-CAPACITY-REVIEW.md) before terms confirmation. The server rechecks the reviewed state when confirming.

Makers can [propose a new agreed ready date](MAKER-SCHEDULE-CHANGE.md) for an unfinished allocation after order confirmation. Buyer acceptance updates Calendar and Workload.

Connected buyers can review [Delivery Plan and deadline alerts](BUYER-DELIVERY-PLAN.md) for current obligations and proposed schedule changes.

Shop product pages use [PDP V2](PDP-V2.md) for responsive details, variant stock recovery and distinct discovery shelves.

## Recently viewed products

Home, PDP and Account show the active browser profile's actual Shop visits from the demo and published catalogues, newest first. See [Recently viewed products](RECENTLY-VIEWED-PRODUCTS.md).

Carousel toolbars show only the navigation arrows. The scrollbar still exposes the current range to screen readers.

## Orders that need attention

Buyer and maker Orders views consolidate eligible tasks into one row per order. The connected views use existing order and batch data. See [order attention](ORDERS-THAT-NEED-ATTENTION.md).

## Order detail redesign

The connected order panel leads with order identity, receipt progress, and the next buyer or maker action. Existing delivery actions and project links are retained. See [order detail UX](ORDER-DETAIL-UX-REDESIGN.md).

## Batch readiness and partial delivery

Connected bulk orders can reserve completed allocation ranges as packed batches, ask the buyer to approve each shipping or pickup plan, and record receipts and replacements by batch. Orders with existing single-delivery records continue through their original workflow. See [batch delivery](BATCH-DELIVERY.md).

## Phase 4 release

The public Pages build includes an editable sourcing draft, browser-based visual matching against sample Shop images, and English, Tamil and Malayalam selection for core interface labels.

The connected build includes verified supplier lookup, authenticated Together pledges with separate supplier acceptance, provider-managed Care appointments and private booking messages, and permission-scoped seller activity and demand aggregates. CI tests these workflows against disposable Supabase. Production activation requires a hosted LOCAIZ backend and applied migrations.

External model integration, connected visual matching, and full translation coverage remain open. See [Phase 4 setup and safeguards](PHASE4.md).

## Earlier implementation notes

Cart, checkout and Quick View show the selected variant photo and product details. Product details use a 4px text gap and wrap on narrow screens.

Shared product cards use a native PDP link over the full card surface. Retail cart and wishlist controls work independently, with variant selection and demo stock limits. Playwright saves responsive screenshots in test output instead of replacing the tracked documentation images.

Retail checkout remains a demo. The retail model links variants to cart keys, stock request names, sourcing product offers and Together listing IDs. Configured environments can browse published offers separately at `/sourcing/published`. That repository applies category, supplier review, offer filtering, ordering and pagination on the server. It reads the existing restricted supplier review status and never grants buyer or seller write access to that field. The Pages build remains in Demo Mode.

The PLP/PDP draft adds combinable product facets, a keyboard-accessible quick-view dialog, variant-specific demo retail pricing and stock limits, gallery thumbnails and navigation, and a Together link for eligible standard variants. Sourcing offers keep original currencies and link to the existing quote form. Supplier verification and other live catalogue attributes require published records.

The authenticated stock Playwright cases skip in the ordinary demo suite because they require a seeded loopback Supabase instance and pilot credentials. The GitHub Actions stock-pilot job provisions and seeds that instance, runs sourcing RLS checks, and runs both authenticated browser cases.

Shop and universal search support URL-backed price filtering, price sorting in both directions, pagination and grid/list views. The product detail page supports keyboard-accessible image enlargement and retail quantity validation with a subtotal. Products with an explicit sourcing catalogue link display sample supplier offers and tier prices and link to the existing Product Passport for enquiries.

Village-to-Global extends the demo catalogue and existing entry points. Browser-local enquiries and storefront drafts use the existing store. The additive Supabase schema has no hosted connection. Authenticated Nearby Stock Confirmation continues to use its Phase 2 configuration.

The local code implements the initial browser demo across all seven marketplace destinations. See the [feature matrix](FEATURE-MATRIX.md) for gaps against the full brief. The frontend uses fixture prices, shops, stock, provider and supplier records; transactions stay in the browser.

Backend work is documented at the design level. Full marketplace data, production auth, sharing between participants, private attachments, seller verification, and real fulfilment remain pending. Public demo publication requires GitHub access and repository approval.

## Verified locally

- The locked dependency install completed.
- Lint, TypeScript checks, four Vitest tests and the Vite production build passed with Node 22.22.0.
- All eleven Playwright tests passed against the production bundle in Chrome, including the six requested viewport widths.
- The brand ZIP passed its integrity check. All three guideline pages were rendered and visually reviewed.
- The production build reports chunk-size warnings. MapLibre loads on demand.

GitHub Actions published the [public Pages demo](https://ananthapradeep.github.io/locaiz/). Its homepage, Shop route and Shop route refresh were verified after deployment.

The Phase 2 source includes an opt-in Supabase stock pilot. When the frontend has no Supabase configuration, the existing stock experience is labelled Demo Mode. A hosted LOCAIZ Supabase project and verified participating shops have yet to be configured. The connected test suite targets a disposable local Supabase stack.

## Verified locally

- The locked dependency install completed.
- Lint, TypeScript checks, four Vitest tests and the Vite production build passed with Node 22.22.0.
- All eleven Playwright tests passed against the production bundle in Chrome, including the six requested viewport widths.
- The brand ZIP passed its integrity check. All three guideline pages were rendered and visually reviewed.
- The production build reports chunk-size warnings. MapLibre loads on demand.

GitHub Actions and the public Pages URL remain unverified.

About and Contact have public hash routes. Contact offers category routing and a validation-only demo preview. Live support submission and verified organisation details are pending.

The shared footer includes marketplace, account, support and company navigation with a dynamic copyright year. Social icons are visible as standalone marks. Links activate only for enabled, validated official profiles. Unit tests exercise social markup and Playwright covers routes and responsive layout.

Shop includes 50 illustrative products across ten departments with 12 items per page, URL-backed filters, product-specific details and 50 local primary images. Run node scripts/audit-catalogue.mjs with Node 22 to verify the seed and image inventory. See PRODUCT-IMAGE-SOURCES.md and the catalogue contact sheet for image provenance and mappings.

Saved Searches and Match Alerts support Shop, Universal Search and Global Atlas in browser-local Demo Mode. See [Saved Searches](SAVED-SEARCHES.md) for the simulator and [Matching Engine](MATCHING-ENGINE.md) for the future authenticated design.
The desktop Shop filter panel stays in view while scrolling results, with a fixed heading and a separate scroll area for filter options. The mobile Filters dialog remains available.

Supplier Quote Comparison supports same-requirement comparisons, explicit cost completeness and delivery warnings, and local buyer decisions. See [Supplier Quote Comparison](SUPPLIER-QUOTE-COMPARISON.md).

Find It Your Way connects Home, guided Search, PDP buying options, the existing stock pilot and a reviewed Connect handoff. See [Find It Your Way](FIND-IT-YOUR-WAY.md).
Search fields in the header, Shop and guided discovery use an inverse surface with theme-aware text, placeholder and focus contrast.

Home includes three curated campaigns with responsive ImageGen artwork, theme-aware HTML copy and filtered Shop or Global Atlas destinations. See [Homepage campaigns](HOMEPAGE-CAMPAIGNS.md).

Header and Footer share theme-aware original SVG branding. First load uses a branded overlay with saved-theme bootstrap and recovery states. See [App loading screen](APP-LOADING-SCREEN.md).

The repository includes an optional connected Marketplace Foundation build. Public GitHub Pages remains Demo Mode. See [setup and verification](MARKETPLACE-FOUNDATION.md).

## Phase 5 production readiness

See [Phase 5 readiness](PHASE5-PRODUCTION-READINESS.md) and the [baseline audit](PHASE5-9-BASELINE-AUDIT.md). Hosted verification and pilot activation are pending.

## RFQ drafts and regional crafts

The signed-in Buyer workspace can save an unfinished RFQ to this browser. My Buying Journey lists drafts for the current account, including the last edit time and Resume and Delete actions. Drafts contain form text and supplier IDs. Attachment files stay out of browser storage and must be selected again. Successful submission removes the draft. Drafts are browser-local and the browser profile owner can access its stored data.

Home includes curated Tamil Nadu and Kerala craft examples with ImageGen collection and craft illustrations. A craft opens a prefilled requirement in the public demo or an RFQ in a connected build. These examples are sourcing prompts with illustrative images. Seller availability and provenance depend on the actual supplier offer.

Craft references: [Tamil Nadu Handicrafts Development Corporation](https://tnhdc.poompuhar.com/welcome/handicraftmap) and [Kerala Tourism](https://www.keralatourism.org/souvenirs).

## Regional Maker Discovery

Home craft cards and Global Atlas open the regional maker directory. State, craft and locality filters use shareable hash routes. Demo mode provides labelled sample makers and local sourcing requests. Connected results use published, current offers from verified maker businesses based in the selected region. Maker profiles carry the craft and preferred supplier into the signed-in RFQ. A general sourcing request is available when a craft has no maker match.

## Custom craft briefs and sample quotes

Regional basket, painting and textile sourcing forms offer craft-specific fields and an optional sample quantity alongside the planned bulk quantity. Connected buyers can review the selected makers and delivery details, save a draft, or send the RFQ. Sellers see the readable brief in the conversation and may provide sample cost, lead time, and a delivery option in their quote. Sample terms are informational and excluded from bulk order totals. The public demo reviews and saves a local requirement. The signed-in workflow runs in the disposable CI backend.

## Sample approval and bulk order handoff

Connected RFQ conversations can confirm and track quoted samples separately from bulk orders. The buyer chooses an offered delivery method, confirms receipt and approves or requests changes with feedback. The maker marks preparation and shipment or pickup readiness. A changes request requires a newer sample quote for the next round. Earlier rounds and feedback remain visible in the conversation. My Buying Journey includes a Samples activity filter.

A sample request is optional until accepted by the buyer. Once requested, the latest round must be approved before a bulk order can be created for that conversation. The approved sample is snapshotted alongside the bulk quote on explicit order confirmation. Sample charges do not enter bulk totals. Public Demo Mode continues to show sample terms and draft requirements. Connected lifecycle verification uses disposable Supabase only.

## Bulk production tracker

Makers can start production tracking on a confirmed bulk order and record making, quality check and packed updates. The buyer sees the approved sample reference on the order, agreed quantity, original estimated ready date and update history. Date changes require a reason and appear under Production in My Buying Journey. The original estimate is calculated from the order confirmation date in UTC and the agreed production days. Older orders without recorded production days show an unrecorded original estimate.

Once tracking starts, the order must be fully packed before the existing dispatch or ready-for-pickup action can proceed. Orders that have no production updates can continue through their existing fulfilment flow. Hosted marketplace activation remains outside the development release.

## Delivery and pickup confirmation

The maker records shipping details (carrier, tracking number and estimated delivery) or pickup details (location, time window and collection instructions) from the order conversation. The agreed quote determines the method. Tracked orders must be packed first. The buyer then records received quantity. Full receipt completes the order, while a shortage records the missing quantity and puts the order in dispute. Both participants can review the record, and buyers can find dispatch, pickup readiness and receipts under Delivery in My Buying Journey.

This development flow uses maker-entered tracking details. Previously handed-off orders without a delivery record keep their legacy completion action. Structured handoff and receipt checks run in disposable connected CI. Public Pages remains in Demo Mode.

## Shortage resolution and replacement

For an order with a recorded shortage, the maker can propose a shipping or pickup replacement with a quantity and expected date. The buyer can accept or jump to the private conversation for clarification. Once accepted, the buyer records the actual replacement quantity received. Partial receipts leave the remaining shortage open for another proposal. The order completes once total original and replacement receipts match the agreed quantity. The original receipt stays in history, and proposal, acceptance and receipt events appear under Delivery in My Buying Journey.

Connected tests cover partial replacement, quantity limits, buyer and maker permissions, and retry handling. This development flow records fulfilment only.

## Reorder with saved specifications

A completed order offers Reorder this design in the buyer conversation. The new RFQ starts with the original specifications, quantity, destination and maker if still verified. Buyers can edit the quantity, destination, required date and specifications, review what changed, save a browser draft or send a fresh RFQ. Previous sample quantities stay out of the new request. An approved sample and the original order are available as references to participants who can already access the original order. An alternate verified maker gets the new brief, with original-order content protected by the existing order policy.

Reorder submission validates completed order ownership and links the fresh RFQ to its source. Current price, minimum quantity, lead time and delivery terms are confirmed through a new supplier quote. Catalogue-based reorder remains available through Bulk Buying.

## Saved Designs and repeat buying

A signed-in buyer can save a named design from a completed order and find it under My Buying Journey → Saved Designs. Search matches terms in the design name and specifications. Save as new design creates a separate copy with editable specifications while preserving the original.

Start RFQ uses the selected design's specifications and the original order's maker and approved sample context. Buyers can change quantity, destination and deadline, choose another verified maker and save or send a fresh RFQ. Saved designs are private to the buyer's connected account. Drafts remain browser-local. The workflow is verified with disposable Supabase in CI.

## Marketplace visual refresh

Nearby, Global Atlas, Care, Connect and public Business use shared campaigns and original illustrative discovery media. See [placements and verification](MARKETPLACE-VISUAL-REFRESH.md), [campaign configuration](MARKETPLACE-CAMPAIGNS.md) and [asset manifest](MARKETPLACE-IMAGE-ASSETS.md).

### Global Atlas city overview

The city overview includes a sourcing directory campaign and labelled category illustrations for eleven cities and two sample manufacturers.

### Saved Makers and sourcing shortlist

Global Atlas offers, Regional Maker Discovery and supplier profiles can save one entry per maker. My Buying Journey has a named shortlist, per-maker notes, filters and comparison for up to three makers. The demo shortlist is browser-local. Connected users have separate browser-local shortlists by account. Notes stay in browser storage and are omitted from RFQ handoffs. Comparisons use the details captured at save time. Verified connected suppliers use the existing RFQ and draft flow.

### Sourcing projects and multi-maker RFQs

My Buying Journey groups one shared brief and up to three Saved Makers in each sourcing project. Drafts and project names stay in the current browser, partitioned by signed-in account. Demo Mode supports draft and review. Connected review previews the recipients and shared fields, then uses the existing idempotent RFQ action to send once and the buyer's own RFQ data to recover its status. Individual replies and quote comparison reuse the existing supplier conversations. Saved Makers notes are not included in the RFQ.

### Sourcing Project Decision and Order Handoff

Connected buyers can save one private decision per project RFQ, compare quote revisions, explicitly select the current quote, and follow the selected sample, order and fulfilment. Decisions with an RFQ restore across authenticated devices. The public demo retains browser-local project drafting and review.

### Shared specification revisions

See [Sourcing brief revisions](SOURCING-BRIEF-REVISIONS.md) for version history, private drafts, maker acknowledgement and quote eligibility.

### Post-confirmation order changes

The connected order conversation supports jointly agreed changes with immutable proposals and amendments, completed-unit protection, effective totals and allocation-specific ready dates. Demo Mode shows an illustrative allocation.

See [Variant restock alerts](VARIANT-RESTOCK-ALERTS.md) for exact-SKU alerts, connected eligibility, and the public demo simulation.

See [PDP V3](PDP-V3.md) for the current product presentation and [responsive QA](PRODUCT-DETAIL-RESPONSIVE-QA.md).

See [Compare variants](VARIANT-COMPARISON.md) for same-product price, stock, and buying options.

See [Compare buying offers](OFFER-COMPARISON.md) for exact-variant offer terms and quantity-aware enquiries.

See [Saved buying offers](SAVED-BUYING-OFFERS.md) for account snapshots, current-term rechecks and enquiry continuation.

See [Compare landed cost by delivery location](LANDED-COST-COMPARISON.md) for destination-specific delivery charges, saved snapshots and the exact-offer enquiry handoff.

[Product Q&A](PRODUCT-QA.md) adds private product questions, reviewed public seller answers, and an exact variant enquiry handoff.

[In the Box & What You Need](PRODUCT-BOX-CONTENTS.md) shows SKU package contents, exact-offer bundles, seller drafts and published snapshots, and a Box Contents question handoff.

The [responsive PDP](PDP-V3.md) keeps the gallery in view on desktop while the complete description, specifications, and buy controls follow the main page scroll. Narrow screens stack both columns. Product Q&A is the final collapsible section above the footer.
