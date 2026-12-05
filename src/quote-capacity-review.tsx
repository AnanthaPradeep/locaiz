import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { shiftDate } from "./fulfilment-calendar";
import { marketClient } from "./market-foundation";

type CapacityReview = {
  token: string; quote: string; revision: number; name: string; quantity: number; quantityUnit: string;
  readyDate: string | null; week: string | null; groupName: string | null; unit: string | null; active: boolean | null;
  capacity: number | null; pending: number; available: number | null; projected: number | null;
  overbooked: number | null; incomplete: boolean; requiresAcknowledgement: boolean;
};
const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: "medium", timeZone: "UTC"});
const showDate = (date: string) => dateFormat.format(new Date(date + "T00:00:00Z"));

export function QuoteCapacityReview({user, thread, quote, seller, commercialTerms, onRevise}: {
  user: string; thread: string; quote: string; seller?: string;
  commercialTerms: {price: string; moq: number; productionDays: number; method: string;
    transitDays: number | null; expiresAt: string; briefVersion?: number};
  onRevise: () => void;
}) {
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState("");
  const [acknowledged, setAcknowledged] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const reviewKey = ["market", "quote-capacity-review", user, thread, quote];
  const review = useQuery({
    queryKey: reviewKey,
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 15000,
    queryFn: async ({signal}) => {
      const {data, error} = await marketClient!.rpc("review_quote_capacity", {thread_key: thread, quote_key: quote})
        .abortSignal(signal);
      if (error) throw error;
      return data as unknown as CapacityReview;
    },
  });
  const current = review.data;
  const changed = !!seen && !!current && seen !== current.token;
  const warningAccepted = !!current && acknowledged === current.token;
  useEffect(() => { if (open) heading.current?.focus(); }, [open]);
  useEffect(() => {
    if (open && current) setSeen((previous) => previous || current.token);
  }, [open, current]);
  function close() {
    setOpen(false);
    setMessage("");
    setSeen("");
    setAcknowledged("");
    opener.current?.focus();
  }
  async function confirm() {
    if (!current || review.isError || changed || (current.requiresAcknowledgement && !warningAccepted) || pending) return;
    setSeen(current.token);
    setPending(true);
    setMessage("");
    const {error} = await marketClient!.rpc("journey_action", {command: "confirm_terms",
      payload: {id: thread, quote, reviewToken: current.token, confirmationKey: requestKey, capacityAcknowledged: warningAccepted}});
    if (error) {
      setMessage(error.message);
      if (/review changed or expired/i.test(error.message)) {
        setAcknowledged("");
        await review.refetch();
      }
      setPending(false);
      return;
    }
    await cache.invalidateQueries({queryKey: ["market"]});
    setPending(false);
    close();
  }
  return <div className="market-stack quote-capacity-review">
    <button type="button" ref={opener} className="button" aria-expanded={open}
      onClick={() => {
        if (open) close();
        else {
          cache.removeQueries({queryKey: reviewKey, exact: true});
          setRequestKey(crypto.randomUUID());
          setOpen(true);
        }
      }} disabled={pending}>Confirm quoted terms</button>
    {open && <section className="record market-stack" aria-label="Review Selected Quote">
      <h4 ref={heading} tabIndex={-1}>Review Selected Quote</h4>
      {review.isPending && <p role="status">Checking current seller workload…</p>}
      {review.isError && <p role="alert">{review.error.message || "Could not refresh the capacity review."}</p>}
      {message && <p role="alert">{message}</p>}
      {current && !review.isError && <>
        <p>{seller && seller + " · "}{current.name} · Quote revision {current.revision}</p>
        <p>{current.quantity} {current.quantityUnit} requested · {commercialTerms.price} per unit · Minimum order {commercialTerms.moq}</p>
        <p>{commercialTerms.productionDays} production days · {commercialTerms.method === "pickup" ? "Pickup" : "Shipping"}
          {commercialTerms.method === "shipping" && commercialTerms.transitDays !== null && ` · ${commercialTerms.transitDays} transit days`}</p>
        <p>Quote valid until {new Date(commercialTerms.expiresAt).toLocaleString()}
          {commercialTerms.briefVersion !== undefined && ` · Brief version ${commercialTerms.briefVersion}`}</p>
        <p>{current.readyDate ? "Proposed ready date " + showDate(current.readyDate) : "Proposed ready date not specified."}</p>
        <h5>Current Weekly Capacity</h5>
        {!current.groupName && <p>Production group not configured.</p>}
        {current.groupName && <p>{current.groupName}{!current.active && " · Inactive group"}</p>}
        {current.week && <p>{showDate(current.week)} – {showDate(shiftDate(current.week, 6))}</p>}
        {current.groupName && current.week && <>
          <p>Confirmed pending: {current.pending} {current.unit}</p>
          <p>Projected workload if ordered: {current.pending + current.quantity} {current.unit}</p>
        </>}
        {current.capacity === null ? <p>Capacity not set for this review.</p> : <>
          <p>Weekly capacity: {current.capacity} {current.unit}</p>
          <p>{current.available} {current.unit} available{current.incomplete && " based on classified and scheduled work"}</p>
          {!!current.overbooked && <p>Already overbooked: {current.overbooked} {current.unit}</p>}
          {current.requiresAcknowledgement ? <p>Projected overbooking: {current.projected} {current.unit}. This quote adds {current.quantity - (current.available ?? 0)} {current.unit} above available capacity.</p> :
            !current.incomplete && current.active && <p>Within configured capacity</p>}
        </>}
        {current.incomplete && <p>Some confirmed work is unclassified or unscheduled. Availability may be lower than shown.</p>}
        {changed && <div role="status" className="market-stack">
          <p>Workload changed. Review the updated figures before confirming.</p>
          <button type="button" className="outline" onClick={() => {setSeen(current.token); setAcknowledged(""); setMessage("");}}>Use updated review</button>
        </div>}
        {current.requiresAcknowledgement && !changed && <label className="check">
          <input type="checkbox" checked={warningAccepted} onChange={(event) => {
            setSeen(current.token);
            setAcknowledged(event.target.checked ? current.token : "");
          }} /> I reviewed the capacity warning and want to proceed.
        </label>}
      </>}
      <div className="actions">
        <button type="button" className="button" disabled={!current || review.isFetching || review.isError || changed || pending ||
          (current.requiresAcknowledgement && !warningAccepted)} onClick={() => void confirm()}>Confirm Existing Terms</button>
        <button type="button" className="outline" disabled={pending} onClick={() => { close(); onRevise(); }}>Revise Quote</button>
        {review.isError && <button type="button" className="outline" onClick={() => void review.refetch()}>Retry review</button>}
        <button type="button" className="outline" disabled={pending} onClick={close}>Cancel review</button>
      </div>
    </section>}
  </div>;
}
