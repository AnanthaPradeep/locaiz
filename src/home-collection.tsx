import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function HomeCollection({ label, layout, items }: {
  label: string;
  layout: "products" | "crafts" | "manufacturers";
  items: { id: string; content: ReactNode }[];
}) {
  const trackId = useId();
  const track = useRef<HTMLUListElement>(null);
  const anchor = useRef(0);
  const [window, setWindow] = useState({ count: 0, first: 0, visibleStart: 0, visibleEnd: 0 });

  function measure(element: HTMLUListElement) {
    const count = Math.min(items.length, Number(getComputedStyle(element).getPropertyValue("--cards-visible")) || 1);
    const firstCard = element.children[0]?.getBoundingClientRect();
    const secondCard = element.children[1]?.getBoundingClientRect();
    const step = firstCard && secondCard ? secondCard.left - firstCard.left : element.clientWidth;
    return { count, step, last: Math.max(0, items.length - count) };
  }

  function sync(element: HTMLUListElement) {
    const { count, step, last } = measure(element);
    const position = step ? element.scrollLeft / step : 0;
    const first = Math.max(0, Math.min(last, Math.round(position)));
    const visibleStart = Math.max(0, Math.ceil(position - 1 / Math.max(1, step)));
    const visibleEnd = Math.min(items.length, Math.floor(position + count + 1 / Math.max(1, step)));
    anchor.current = first;
    setWindow((current) => current.count === count && current.first === first &&
      current.visibleStart === visibleStart && current.visibleEnd === visibleEnd
      ? current : { count, first, visibleStart, visibleEnd });
  }

  useLayoutEffect(() => {
    const element = track.current;
    if (!element) return;
    const resize = () => {
      const { last, step } = measure(element);
      element.scrollLeft = Math.min(anchor.current, last) * step;
      sync(element);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [items.length, layout]);

  if (!items.length) return null;
  const { count, first, visibleStart, visibleEnd } = window;
  const last = Math.max(0, items.length - count);
  function scrollToCard(index: number) {
    const element = track.current;
    if (!element) return;
    const geometry = measure(element);
    element.scrollLeft = Math.max(0, Math.min(geometry.last, index)) * geometry.step;
    sync(element);
  }
  return <div className={`home-collection home-collection-${layout}`}>
    {count > 0 && last > 0 && <div className="home-collection-controls">
      <button type="button" className="outline" aria-label={`Previous ${label}`} aria-controls={trackId}
        aria-disabled={first === 0} onClick={() => scrollToCard(anchor.current - count)}><ChevronLeft size={20} aria-hidden="true" /></button>
      <span role="status">{first + 1}–{first + count} of {items.length}</span>
      <button type="button" className="outline" aria-label={`Next ${label}`} aria-controls={trackId}
        aria-disabled={first >= last} onClick={() => scrollToCard(anchor.current + count)}><ChevronRight size={20} aria-hidden="true" /></button>
    </div>}
    <ul ref={track} id={trackId} role="list" aria-label={label} onScroll={(event) => sync(event.currentTarget)}
      style={{ "--item-count": items.length } as CSSProperties}
      className={`home-collection-track${layout === "products" ? " product-grid" : ""}`}>
      {items.map(({ id, content }, index) => <li key={id} inert={index < visibleStart || index >= visibleEnd}>
        {content}
      </li>)}
    </ul>
    {count > 0 && last > 0 && <input type="range" className="home-collection-scrollbar"
      aria-label={`Scroll ${label}`} aria-controls={trackId}
      aria-valuetext={`${first + 1}–${first + count} of ${items.length}`}
      min={0} max={last} value={first} onChange={(event) => scrollToCard(event.currentTarget.valueAsNumber)} />}
  </div>;
}
