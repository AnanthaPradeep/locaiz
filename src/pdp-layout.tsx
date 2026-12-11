import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

const minimumDetailsHeight = 104;
const minimumPaneHeight = 320;
const viewportBottomGap = 24;

export function PdpLayout({gallery, purchase, details}: {gallery:ReactNode; purchase:ReactNode; details:ReactNode}) {
  const layout = useRef<HTMLDivElement>(null);
  const galleryPane = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLDivElement>(null);
  const information = useRef<HTMLDivElement>(null);
  const buying = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [height,setHeight] = useState(0);
  const [scrollMode,setScrollMode] = useState<"page" | "details" | "column">("page");
  const [galleryOverflows,setGalleryOverflows] = useState(false);
  const [detailsOverflow,setDetailsOverflow] = useState(false);
  useLayoutEffect(() => {
    const grid=layout.current;
    const galleryFrame=galleryPane.current;
    const galleryElement=media.current;
    const informationFrame=information.current;
    const panel=buying.current;
    const viewport=scroll.current;
    const inner=content.current;
    if (!grid || !galleryFrame || !galleryElement || !informationFrame || !panel || !viewport || !inner) return;
    const shellHeader=document.querySelector("header:has(.header-main)");
    const update=()=>{
      const visual = window.visualViewport;
      const top = Math.max(0,grid.getBoundingClientRect().top - (visual?.offsetTop ?? 0));
      const heightAvailable = (visual?.height ?? window.innerHeight) - top - viewportBottomGap;
      const isSplit = getComputedStyle(grid).getPropertyValue("--pdp-columns").trim()==="2";
      const galleryHeight = Math.ceil(galleryElement.getBoundingClientRect().height);
      const gap = Number.parseFloat(getComputedStyle(informationFrame).rowGap) || 0;
      const minimumPinnedHeight = Math.ceil(panel.getBoundingClientRect().height + gap + minimumDetailsHeight);
      const paneHeight = Math.min(
        Math.max(heightAvailable, minimumPaneHeight),
        Math.max(galleryHeight, minimumPinnedHeight),
      );
      setHeight(isSplit ? paneHeight : 0);
      setScrollMode(!isSplit ? "page" : paneHeight >= minimumPinnedHeight ? "details" : "column");
      setGalleryOverflows(galleryFrame.scrollHeight > galleryFrame.clientHeight + 1);
      setDetailsOverflow(viewport.scrollHeight > viewport.clientHeight + 1);
    };
    const observer=new ResizeObserver(update);
    [grid,galleryFrame,galleryElement,informationFrame,panel,viewport,inner].forEach((element)=>observer.observe(element));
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
  return <div ref={layout} className="pdp-layout" data-scroll-mode={scrollMode}
    style={height ? {height} : undefined}>
    <div ref={galleryPane} className="pdp-gallery" role="region" aria-label="Product images"
      tabIndex={scrollMode !== "page" && galleryOverflows ? 0 : undefined}>
      <div ref={media}>{gallery}</div>
    </div>
    <div ref={information} className="pdp-information"
      role={scrollMode === "column" ? "region" : undefined}
      aria-label={scrollMode === "column" ? "Buying and product details" : undefined}
      data-pdp-scroll={scrollMode === "column" ? true : undefined}
      tabIndex={scrollMode === "column" ? 0 : undefined}>
      <div ref={buying} className="pdp-purchase">{purchase}</div>
      <div ref={scroll} className="pdp-details-scroll" role="region" aria-label="Product details"
        data-pdp-scroll={scrollMode === "details" ? true : undefined}
        tabIndex={scrollMode === "details" && detailsOverflow ? 0 : undefined}>
        <div ref={content} className="market-stack pdp-details-content">{details}</div>
      </div>
    </div>
  </div>;
}
