# Add-to-cart confirmation

A successful demo PDP addition confirms the exact variant and increments the cart in one Zustand action. The panel shows the product image, variant, SKU, quantity added, unit price, added subtotal and updated cart subtotal. View cart opens the existing cart. Continue shopping dismisses the panel and returns focus to Add to cart or to quantity when the SKU reaches its stock limit.

The action checks live cart quantity, demo stock and the 99-unit line limit before writing. An unaccepted addition leaves the cart as it was and shows feedback without a success panel. The current confirmation clears when the buyer changes variant or quantity. Quote-only listings continue to use their existing enquiry flow.
