import { useEffect, useRef, useState } from "react";
import { Link, useHref } from "react-router-dom";
import { publicShareUrl, shareVariantPath } from "./product-share";

const mobileShare = "(max-width: 767px), (hover: none) and (pointer: coarse)";

export function ProductShare({product, variant, productName, variantName}: {
  product: string; variant: string; productName: string; variantName: string;
}) {
  const path = shareVariantPath(product, variant);
  const href = useHref(path ?? ".");
  const url = path && publicShareUrl(href, import.meta.env.BASE_URL, new URL(window.location.href));
  const [mobile,setMobile] = useState(()=>window.matchMedia(mobileShare).matches);
  const [status,setStatus] = useState("");
  const [manual,setManual] = useState(false);
  const pending = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const query=window.matchMedia(mobileShare);
    const update=()=>setMobile(query.matches);
    query.addEventListener("change",update);
    return ()=>query.removeEventListener("change",update);
  },[]);
  useEffect(()=>{
    if(manual) {
      input.current?.focus();
      input.current?.select();
    }
  },[manual]);
  if(!url) return null;
  const payload = {title: `${productName} — ${variantName} | LOCAIZ`, url};
  const native = mobile && typeof navigator.share==="function" && (navigator.canShare?.(payload) ?? true);

  async function shareOrCopy() {
    if (!url || pending.current) return;
    pending.current=true;
    setStatus("");
    setManual(false);
    try {
      if (native) await navigator.share(payload);
      else {
        await navigator.clipboard.writeText(url);
        setStatus("Link copied — " + variantName);
      }
    } catch(error) {
      if (native && error instanceof DOMException && error.name==="AbortError") return;
      setStatus(native ? "Sharing is unavailable. Copy the link below." : "Clipboard is unavailable. Copy the link below.");
      setManual(true);
    } finally {
      pending.current=false;
    }
  }

  return <div className="pdp-share">
    <button type="button" className="outline" onClick={()=>void shareOrCopy()}>{native ? "Share" : "Copy link"}</button>
    <span role="status" className="pdp-share-status">{status}</span>
    {manual && <label>Product variant link
      <input ref={input} value={url} readOnly onFocus={event=>event.currentTarget.select()} />
    </label>}
  </div>;
}

export function AvailableVariantLinks({product, variants}: {
  product: string; variants: readonly {id:string; name:string}[];
}) {
  if (!variants.length) return null;
  return <div className="pdp-share-alternatives">
    <p>Available variants</p>
    <ul>{variants.map(variant=>{
      const path=shareVariantPath(product,variant.id);
      return path && <li key={variant.id}><Link to={path}>{variant.name}</Link></li>;
    })}</ul>
  </div>;
}

export function SharedVariantUnavailable({product, variants}: Parameters<typeof AvailableVariantLinks>[0]) {
  return <section className="record pdp-section" aria-label="Shared variant unavailable">
    <h2>Shared variant unavailable</h2>
    <p>The variant in this link is no longer listed. You can view the currently available variants.</p>
    <AvailableVariantLinks product={product} variants={variants} />
  </section>;
}
