import type { ReactNode } from "react";

export function OrderDetailHeader({ reference, title, status, side, method, commercial }: {
  reference: string;
  title: string;
  status: string;
  side: "buyer" | "seller";
  method: string;
  commercial: string;
}) {
  return <header className="order-detail-header">
    <div>
      <h3>Order {reference}</h3>
      <p className="order-detail-title">{title}</p>
      <p>{side === "buyer" ? "Buyer order" : "Maker order"} · {method === "pickup" ? "Pickup" : "Shipping"} · {commercial}</p>
    </div>
    <span className="order-status">{status}</span>
  </header>;
}

export function OrderFulfilmentSummary({ ordered, received, children }: {
  ordered: number;
  received: number;
  children?: ReactNode;
}) {
  const outstanding = ordered - received;
  return <section className="order-overview" aria-label="Order progress">
    <h4>Order progress</h4>
    <p className="order-received"><strong>{received} of {ordered}</strong> received</p>
    <progress value={received} max={ordered}
      aria-label={`${received} of ${ordered} units received, ${outstanding} outstanding`} />
    <p>{outstanding} units outstanding</p>
    {children}
  </section>;
}

export function OrderNextAction({ label, note, target, expand, children }: {
  label: string;
  note: string;
  target: string;
  expand?: boolean;
  children?: ReactNode;
}) {
  return <section className="order-next-action" aria-label="Next action">
    <div><h4>Next action{children && <> · {children}</>}</h4><p>{note}</p></div>
    <button type="button" className="button" onClick={() => {
      const destination = document.getElementById(target);
      if (expand && destination instanceof HTMLDetailsElement) destination.open = true;
      destination?.scrollIntoView({ block: "start" });
      destination?.focus({ preventScroll: true });
    }}>{label}</button>
  </section>;
}
