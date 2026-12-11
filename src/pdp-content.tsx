import { useLayoutEffect, useRef, type ReactNode } from "react";

export function jumpToPdpSection(origin:HTMLElement,id:string) {
      const layout=origin.closest(".pdp-layout");
      const heading=layout?.querySelector<HTMLElement>("#"+id) ?? origin.closest("main")?.querySelector<HTMLElement>("#"+id);
      if (!heading) return;
      if (heading instanceof HTMLElement && heading.tagName==="SUMMARY" && heading.parentElement instanceof HTMLDetailsElement) {
        heading.parentElement.open=true;
      }
      heading.focus({preventScroll:true});
      const pane=heading.closest<HTMLElement>('[data-pdp-scroll="true"]');
      if (!pane) {
        heading.scrollIntoView({block:"start"});
        return;
      }
      pane.scrollTop += heading.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientTop - 8;
      const {top,bottom}=heading.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight) heading.scrollIntoView({block:"nearest"});
}

export function PdpSectionJump({id,label}:{id:string;label:string}) {
  return <button type="button" className="outline" onClick={event=>jumpToPdpSection(event.currentTarget,id)}>{label}</button>;
}

export function PdpDetailNav({ sections }: {sections: readonly (readonly [string,string])[]}) {
  if (!sections.length) return null;
  return <nav className="actions pdp-detail-nav" aria-label="Product detail sections">
    {sections.map(([id,label])=><PdpSectionJump id={id} label={label} key={id} />)}
  </nav>;
}

export function PdpSection({id, title, children}: {id:string;title:string;children:ReactNode}) {
  return <section className="record pdp-section" aria-labelledby={id}>
    <h2 id={id} tabIndex={-1}>{title}</h2>
    {children}
  </section>;
}

export function PdpFacts({facts}: {facts:readonly (readonly [string,string])[]}) {
  return <dl className="pdp-facts">{facts.map(([label,value])=>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function PdpGalleryControls({index,count,select,move,thumbnail}: {
  index:number;count:number;select:(index:number)=>void;move:(step:number)=>void;thumbnail:(index:number)=>ReactNode;
}) {
  const strip=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const track=strip.current;
    const selected=track?.children[index];
    if (!track || !selected) return;
    const item=selected.getBoundingClientRect();
    const frame=track.getBoundingClientRect();
    if (item.left<frame.left+3) track.scrollLeft+=item.left-frame.left-3;
    else if (item.right>frame.right-3) track.scrollLeft+=item.right-frame.right+3;
  },[index,count]);
  return count>1 && <div className="pdp-gallery-bar">
    <button type="button" className="outline" onClick={()=>move(-1)} aria-label="Previous gallery image">‹</button>
    <div className="pdp-thumbnail-strip" ref={strip} aria-label="Product thumbnails">
      {Array.from({length:count},(_,position)=><button type="button" className="outline" key={position}
        aria-label={"Photo "+(position+1)} aria-pressed={index===position} onClick={()=>select(position)}>
        {thumbnail(position)}
      </button>)}
    </div>
    <button type="button" className="outline" onClick={()=>move(1)} aria-label="Next gallery image">›</button>
    <span className="pdp-image-counter" role="status">{index+1} / {count} images</span>
  </div>;
}

export function PdpDescription({text}: {text:string}) {
  if (text.length<=500) return <p className="pdp-description">{text}</p>;
  const boundary=text.lastIndexOf(" ",450);
  const end=boundary>200 ? boundary : 450;
  return <div className="pdp-long-description">
    <p className="pdp-description">{text.slice(0,end)}…</p>
    <details className="pdp-disclosure">
      <summary>Read full description</summary>
      <p className="pdp-description">{text}</p>
    </details>
  </div>;
}
