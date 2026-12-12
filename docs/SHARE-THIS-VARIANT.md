# Share This Variant

Public product pages let buyers share the currently selected variant without signing in. Desktop uses **Copy link**. Phones and touch-first devices use **Share** when the browser can share a link. Otherwise they use **Copy link**. If either operation fails, LOCAIZ focuses a read-only field with the share URL selected for manual copying. Dismissing a native share sheet leaves the page as it was.

## Public links

The public link format is `https://ananthapradeep.github.io/locaiz/#/listing/shop/studio-headphones?item=studio-headphones&sku=gift`. `shareVariantPath` in `src/product-share.ts` uses the existing restock route format with a product/SKU allowlist. The Share control uses React Router's generated hash route and the Vite deployment base on the current origin. Connected environments keep their own origin and base. Local preview links work where the local server can be reached.

The link contains the public product ID and exact SKU. Sender account and cart data, quantity, private enquiries, delivery settings, offer IDs, prices, stock snapshots and alert parameters stay out of the link. Sharing does not reserve stock or create a cart, enquiry or subscription.

## Opening a link

The URL selects the variant during navigation, Back/Forward and refresh. Demo products show current catalogue fixture prices and labelled demo stock. Published listings use the existing public offers query and exact-SKU availability check. Connected images are product-level media. The demo gallery uses selected-variant images where supplied. Sold-out variants stay selected with the existing recovery actions. An unknown SKU offers explicit choices before showing purchase actions. An eligible authenticated action uses the existing login return with the exact SKU.

Native sharing can offer WhatsApp when supported by the device. Link previews may use generic LOCAIZ metadata because the share URL uses a client-side hash.

## Verification

Unit tests cover route construction, SKU encoding, malformed identities, privacy and deployment bases. Playwright covers Clipboard and Web Share payloads, cancellation, fallback, a signed-out receiver, current demo data, same-component navigation, refresh and unavailable variants. Connected CI uses the supplier inventory action to check a previously in-stock SKU after it sells out. A receiver-side response fixture supplies an updated offer price to verify the current-offer lookup with an unchanged share URL.
