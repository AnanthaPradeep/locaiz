import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

const minimumDetailsHeight = 104;
const viewportBottomGap = 24;

export function PdpLayout({gallery, purchase, details}: {gallery:ReactNode; purchase:ReactNode; details:ReactNode}) {
  const layout = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLDivElement>(null);
  const buying = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [height,setHeight] = useState(0);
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
      const visual = window.visualViewport;
      const top = Math.max(0,grid.getBoundingClientRect().top - (visual?.offsetTop ?? 0));
      const heightAvailable = (visual?.height ?? window.innerHeight) - top - viewportBottomGap;
      const purchaseHeight=panel.getBoundingClientRect().height;
      const isSplit = getComputedStyle(grid).getPropertyValue("--pdp-columns").trim()==="2";
      // Both measured columns keep their intrinsic size in either mode.
      const galleryHeight = Math.ceil(galleryElement.getBoundingClientRect().height);
      const gap = Number.parseFloat(getComputedStyle(panel.parentElement!).rowGap) || 0;
      const fits = isSplit && galleryHeight <= heightAvailable &&
        galleryHeight >= purchaseHeight + gap + minimumDetailsHeight;
      setHeight(fits ? galleryHeight : 0);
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
  return <div ref={layout} className="pdp-layout" data-bounded={!!height}
    style={height ? {height} : undefined}>
    <div ref={media} className="pdp-gallery">{gallery}</div>
    <div className="pdp-information">
      <div ref={buying} className="pdp-purchase">{purchase}</div>
      <div ref={scroll} className="pdp-details-scroll" role="region" aria-label="Product details"
        tabIndex={height && overflow ? 0 : undefined}>
        <div ref={content} className="market-stack pdp-details-content">{details}</div>
      </div>
    </div>
  </div>;
}
