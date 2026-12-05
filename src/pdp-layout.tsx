import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export function PdpLayout({gallery, purchase, details}: {gallery:ReactNode; purchase:ReactNode; details:ReactNode}) {
  const layout = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLDivElement>(null);
  const buying = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [height,setHeight] = useState(0);
  const [galleryLimit, setGalleryLimit] = useState(0);
  const [scrollPurchase, setScrollPurchase] = useState(false);
  const [overflow,setOverflow] = useState(false);
  useLayoutEffect(() => {
    const grid=layout.current;
    const galleryElement=media.current;
    const panel=buying.current;
    const viewport=scroll.current;
    const inner=content.current;
    if (!grid || !galleryElement || !panel || !viewport || !inner) return;
    const shellHeader=document.querySelector("header:has(.header-main)");
    const update=()=>{
      const top=grid.getBoundingClientRect().top+window.scrollY;
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const heightAvailable = Math.min(760, Math.max(320, Math.floor(viewportHeight - top - 24)));
      const purchaseHeight=panel.getBoundingClientRect().height;
      const isSplit = window.matchMedia("(min-width: 768px)").matches && grid.clientWidth >= 710;
      const galleryHeight = Math.round(galleryElement.getBoundingClientRect().height);
      const splitHeight = Math.min(heightAvailable, Math.max(320, galleryHeight));
      setGalleryLimit(isSplit ? heightAvailable : 0);
      setHeight(isSplit ? splitHeight : 0);
      setScrollPurchase(isSplit && splitHeight - purchaseHeight < 120);
      setOverflow(viewport.scrollHeight>viewport.clientHeight+2);
    };
    const observer=new ResizeObserver(update);
    [grid,galleryElement,panel,viewport,inner].forEach((element)=>observer.observe(element));
    if (shellHeader) observer.observe(shellHeader);
    window.addEventListener("resize",update);
    window.visualViewport?.addEventListener("resize",update);
    update();
    return ()=>{
      observer.disconnect();
      window.removeEventListener("resize",update);
      window.visualViewport?.removeEventListener("resize",update);
    };
  },[]);
  return <div ref={layout} className="pdp-layout" data-bounded={!!height} data-scroll-purchase={scrollPurchase}
    style={height ? {height, "--pdp-gallery-limit": galleryLimit + "px"} as CSSProperties : undefined}>
    <div ref={media} className="pdp-gallery">{gallery}</div>
    <div className="pdp-information" role={scrollPurchase ? "region" : undefined}
      aria-label={scrollPurchase ? "Product information and purchase options" : undefined}
      tabIndex={scrollPurchase ? 0 : undefined}>
      <div ref={buying} className="pdp-purchase">{purchase}</div>
      <div ref={scroll} className="pdp-details-scroll" role="region" aria-label="Product details"
        tabIndex={height && !scrollPurchase && overflow ? 0 : undefined}>
        <div ref={content} className="market-stack pdp-details-content">{details}</div>
      </div>
    </div>
  </div>;
}
