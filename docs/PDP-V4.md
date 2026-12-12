# PDP V4 — Verified reviews and cart confirmation

Connected product pages show a rating shortcut beside the title and a verified reviews section below buying offers. The shortcut moves focus to the review heading. The selected variant and quantity are preserved. Seller Q&A stays at the end of the page.

Demo product pages confirm successful cart additions inline. Studio Wireless Headphones shows a labelled sample rating and review section above Questions & Answers. Other demo products show an empty reviews state. Connected quote listings continue through their existing enquiry and RFQ routes.

- [Verified reviews](VERIFIED-REVIEWS.md)
- [Add-to-cart confirmation](ADD-TO-CART-CONFIRMATION.md)

`e2e/pdp-v4.spec.ts` covers cart behavior and screenshots in light and dark themes at responsive desktop, short desktop, tablet and phone sizes. The disposable Supabase CI runs the connected review tests and SQL fixture assertions.

[PLP V2](PLP-V2.md) reuses the compact score layout and links directly to reviews on the selected variant PDP.
