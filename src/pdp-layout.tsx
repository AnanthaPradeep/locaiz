import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export function PdpLayout({gallery, purchase, details}: {gallery:ReactNode; purchase:ReactNode; details:ReactNode}) {
  const layout = useRef<HTMLDivElement>(null);
  const buying = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [height,setHeight] = useState(0);
  const [overflow,setOverflow] = useState(false);
  useLayoutEffect(() => {
    const grid=layout.current;
    const panel=buying.current;
    const viewport=scroll.current;
    const inner=content.current;
    if (!grid || !panel || !viewport || !inner) return;
    const shellHeader=document.querySelector("header:has(.header-main)");
    const update=()=>{
      const top=grid.getBoundingClientRect().top+window.scrollY;
      const heightAvailable=Math.min(760,Math.floor((window.visualViewport?.height ?? window.innerHeight)-top-24));
      const purchaseHeight=panel.getBoundingClientRect().height;
      setHeight(grid.clientWidth>=710 && heightAvailable>=375 && heightAvailable-purchaseHeight>=138 ? heightAvailable : 0);
      setOverflow(viewport.scrollHeight>viewport.clientHeight+2);
    };
    const observer=new ResizeObserver(update);
    [grid,panel,viewport,inner].forEach((element)=>observer.observe(element));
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
    style={height ? {height,"--pdp-height":height+"px"} as CSSProperties : undefined}>
    <div className="pdp-gallery">{gallery}</div>
    <div className="pdp-information">
      <div ref={buying} className="pdp-purchase">{purchase}</div>
      <div ref={scroll} className="pdp-details-scroll" role="region" aria-label="Product details"
        tabIndex={height && overflow ? 0 : undefined}>
        <div ref={content} className="market-stack pdp-details-content">{details}</div>
      </div>
    </div>
  </div>;
}
