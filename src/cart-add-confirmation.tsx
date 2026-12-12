import { useState } from "react";
import { Package } from "lucide-react";
import { Link } from "react-router-dom";
import { asset, money } from "./catalog";
import type { DemoCartAddition } from "./product-commerce";

export function CartAddConfirmation({ added, onDismiss }: {
  added: Extract<DemoCartAddition, {ok:true}>;
  onDismiss: () => void;
}) {
  const [failedPhoto,setFailedPhoto] = useState<string>();
  return <section className="record pdp-cart-confirmation" aria-label="Added to cart">
    <h2>Added to cart</h2>
    <div className="pdp-cart-confirmation-item">
      <div className="pdp-cart-confirmation-image">
        {added.photo && failedPhoto !== added.photo
          ? <img src={asset(`images/${added.photo}.webp`)} alt={added.product} width={72} height={72}
            onError={() => setFailedPhoto(added.photo)} />
          : <Package size={28} aria-hidden="true" />}
      </div>
      <div>
        <strong>{added.product}</strong>
        <p>{added.variant} · {added.sku}</p>
        <p>Added quantity {added.quantity} · {money(added.unitPrice)} per unit</p>
      </div>
    </div>
    <dl className="pdp-cart-confirmation-totals">
      <div><dt>Added line subtotal</dt><dd>{money(added.lineSubtotal)}</dd></div>
      <div><dt>Cart subtotal</dt><dd>{money(added.cartSubtotal)}</dd></div>
    </dl>
    <div className="actions">
      <Link className="button" to="/account/cart">View cart</Link>
      <button type="button" className="outline" onClick={onDismiss}>Continue shopping</button>
    </div>
  </section>;
}
