import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { calendarDate, dateOnly, shiftDate, weekStart } from "./fulfilment-calendar";
import { useMarketMutation } from "./market-account";
import { marketClient } from "./market-foundation";
import { orderActionHref } from "./order-attention";
import { readCalendarOrders } from "./seller-calendar";
import { capacityFor, pendingWorkload, type AllocationGroup, type CapacityGroup } from "./seller-workload-model";

type WeeklySetting = {group_id: string; week_start: string; capacity_units: number; note: string};
const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const formatDate = (value: string) => shortDate.format(new Date(value + "T00:00:00Z"));
const weekLabel = (value: string) => formatDate(value) + " – " + formatDate(shiftDate(value, 6));

function useWorkload(user: string, business: string) {
  return useQuery({
    queryKey: ["market", "seller-workload", user, business],
    enabled: Boolean(business),
    refetchInterval: 15000,
    queryFn: async ({signal}) => {
      const client = marketClient!;
      async function read<T>(table: string, columns: string, order: string[]) {
        const rows: T[] = [];
        for (let start = 0; ; start += 200) {
          const query = client.from(table).select(columns).eq("business_id", business);
          for (const column of order) query.order(column);
          const {data, error} = await query.range(start, start + 199).abortSignal(signal).overrideTypes<T[], {merge: false}>();
          if (error) throw error;
          rows.push(...data);
          if (data.length < 200) return rows;
        }
      }
      const [groups, weekly, products, quotes, allocations, orders] = await Promise.all([
        read<CapacityGroup>("seller_capacity_groups", "id,name,unit,active", ["name", "id"]),
        read<WeeklySetting>("seller_weekly_capacities", "group_id,week_start,capacity_units,note", ["group_id", "week_start"]),
        read<{product_id: string; group_id: string}>("seller_product_capacity_groups", "product_id,group_id", ["product_id"]),
        read<{quote_id: string; group_id: string}>("seller_quote_capacity_groups", "quote_id,group_id", ["quote_id"]),
        read<AllocationGroup>("seller_order_capacity_allocations", "order_id,first_unit,last_unit,group_id,updated_at", ["order_id","first_unit","last_unit"]),
        readCalendarOrders(user, business, signal),
      ]);
      const productGroups = new Map(products.map((item) => [item.product_id, item.group_id]));
      const quoteGroups = new Map(quotes.map((item) => [item.quote_id, item.group_id]));
      return {groups, weekly, productGroups, quoteGroups, items: pendingWorkload(orders, productGroups, quoteGroups, allocations)};
    },
  });
}

type WorkloadData = NonNullable<ReturnType<typeof useWorkload>["data"]>;

function weekCapacity(data: WorkloadData, group: string, week: string, proposed = 0) {
  return capacityFor(data.items, group, week, data.weekly.find((entry) => entry.group_id === group && entry.week_start === week)?.capacity_units ?? null, proposed);
}

function IncompleteWorkload() {
  return <p>Some confirmed work is unclassified or unscheduled. Availability may be lower than shown.</p>;
}

export function QuoteCapacity({user, business, quantity, product, quote, initialGroup, initialDate}: {
  user: string; business: string; quantity: number; product: string | null; quote?: string;
  initialGroup?: string; initialDate: string;
}) {
  const query = useWorkload(user, business);
  const [choice, setChoice] = useState(initialGroup);
  const [day, setDay] = useState(initialDate);
  const data = query.data;
  const active = data?.groups.filter((group) => group.active) ?? [];
  const mapped = product ? data?.productGroups.get(product) : undefined;
  const previous = quote ? data?.quoteGroups.get(quote) : undefined;
  const selected = choice ?? mapped ?? previous ?? "";
  const group = active.find((entry) => entry.id === selected);
  const date = dateOnly(day);
  const week = date ? weekStart(date) : null;
  const preview = data && group && week ? weekCapacity(data, group.id, week, quantity) : null;
  const alternative = data && group && week && preview?.additionalOverage
    ? [1, 2, 3, 4].map((offset) => shiftDate(week, offset * 7)).find((candidate) => {
      const result = weekCapacity(data, group.id, candidate, quantity);
      return !result.incomplete && result.available !== null && result.available >= quantity;
    }) : undefined;
  return <fieldset className="record market-stack workload-planning">
    <legend>Capacity preview</legend>
    <div className="journey-fields">
      <label>Production group
        <select aria-label="Production group" name="capacityGroup" value={group?.id ?? ""} onChange={(event) => setChoice(event.target.value)}
          required={active.length > 0} disabled={!data || !active.length}>
          <option value="">Select a production group</option>
          {active.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({entry.unit})</option>)}
        </select>
      </label>
      <label>Proposed ready date
        <input name="proposedReadyDate" type="date" min="1900-01-01" max="9999-12-31" value={day}
          onChange={(event) => setDay(event.target.value)} />
      </label>
    </div>
    <p>Proposed production readiness is shared with the buyer on the quote. Confirmed orders follow their agreed schedule.</p>
    <div aria-live="polite" className="market-stack">
      {query.isPending && <p>Loading capacity preview</p>}
      {query.isError && <p>Capacity preview unavailable. <button className="outline" type="button" onClick={() => void query.refetch()}>Retry preview</button></p>}
      {data && active.length === 0 && <p>Capacity not set. Configure a production group in Seller Studio → Workload.</p>}
      {data && active.length > 0 && !preview && <p>Select a group and proposed ready date to check availability.</p>}
      {preview && week && group && <>
        <p>{weekLabel(week)} · {quantity} {group.unit} requested · {preview.pending} confirmed pending</p>
        {preview.capacity === null ? <p>Capacity not set</p> : <>
          <p><strong>{preview.available} {group.unit} available · {preview.additionalOverage} {group.unit} over capacity from this quote</strong></p>
          {!!preview.overbooked && <p>Already overbooked by {preview.overbooked} {group.unit}. Projected total overbooking: {preview.projected}.</p>}
          {!!preview.additionalOverage && <p>Consider a later ready date or discuss partial delivery with the buyer. You can still submit this quote.</p>}
          {alternative && <p>A later configured week has enough capacity: {weekLabel(alternative)}.</p>}
          {preview.additionalOverage === 0 && !preview.incomplete && <p>Within configured capacity.</p>}
        </>}
        {preview.incomplete && <IncompleteWorkload />}
      </>}
    </div>
  </fieldset>;
}

export function SellerWorkload({user, business, name, canManage}: {user: string; business: string; name: string; canManage: boolean}) {
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState("");
  const query = useWorkload(user, business);
  const mutation = useMarketMutation();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const current = weekStart(calendarDate(new Date(), timezone));
  const offset = Number(params.get("weekOffset"));
  const week = shiftDate(current, Number.isInteger(offset) && Math.abs(offset) <= 520 ? offset * 7 : 0);
  const data = query.data;
  const group = data?.groups.find((item) => item.id === selected) ?? data?.groups.find((item) => item.active) ?? data?.groups[0];
  const settings = data?.weekly.find((entry) => entry.group_id === group?.id && entry.week_start === week);
  const summary = data && group ? weekCapacity(data, group.id, week) : undefined;
  const catalogue = useQuery({
    queryKey: ["market", "workload-products", user, business],
    enabled: canManage,
    queryFn: async ({signal}) => {
      const {data: products, error} = await marketClient!.from("sourcing_products").select("id,name")
        .eq("owner_business_id", business).order("name").abortSignal(signal);
      if (error) throw error;
      return products as {id: string; name: string}[];
    },
  });
  function changeWeek(day: string) {
    const next = new URLSearchParams(params);
    next.set("weekOffset", String((Date.parse(day) - Date.parse(current)) / (86400000 * 7)));
    setParams(next, {replace: true});
  }
  function save(event: FormEvent<HTMLFormElement>, table: string, key: string, fields: (data: FormData) => object, message: string) {
    event.preventDefault();
    const row = {business_id: business, ...fields(new FormData(event.currentTarget))};
    void mutation.run(async () => {
      const request = marketClient!.from(table);
      const {error} = table === "seller_capacity_groups" && !("id" in row) ? await request.insert(row) :
        await request.upsert(row, {onConflict: key});
      if (error) throw error;
    }, message);
  }
  function groupOptions(includeInactive = false) {
    return data?.groups.filter((entry) => includeInactive || entry.active).map((entry) =>
      <option key={entry.id} value={entry.id}>{entry.name} ({entry.unit}){!entry.active ? " · Inactive" : ""}</option>);
  }
  function orders(items: WorkloadData["items"], classify = false) {
    return <div className="calendar-entries">{items.map((item) => <article className="record market-stack" key={item.orderId + ":" + item.first}>
      <h4>{item.title}</h4>
      <p>Order {item.orderId.slice(0, 8)} · Units {item.first}–{item.last}</p>
      <p>{item.pending} pending · {item.readyDate ? formatDate(item.readyDate) : "Unscheduled"}</p>
      {!!item.packed && <p>Packed units in this range are excluded.</p>}
      <Link to={orderActionHref("seller", item.thread)}>View Order</Link>
      {item.batchAction && <Link to={orderActionHref("seller", item.thread, item.batchAction)}>Prepare delivery batch</Link>}
      {classify && canManage && data?.groups.some((entry) => entry.active) && <form className="market-stack"
        onSubmit={(event) => save(event, "seller_order_capacity_allocations", "business_id,order_id,first_unit,last_unit",
          (values) => ({order_id: item.orderId, first_unit: item.first, last_unit: item.last, group_id: values.get("group")}), "Allocation classified.")}>
        <label>Classify allocation<select required name="group" defaultValue=""><option value="">Select a group</option>{groupOptions()}</select></label>
        <button className="outline" disabled={mutation.pending}>Save classification</button>
      </form>}
    </article>)}</div>;
  }
  function settingsPanel(title: string, children: ReactNode) {
    return <details className="record"><summary>{title}</summary>{children}</details>;
  }
  return <section className="market-stack" aria-labelledby="workload-title">
    <h2 id="workload-title">Workload &amp; Capacity</h2>
    <p>{name} · Planning timezone {timezone}</p>
    <div className="actions" role="group" aria-label="Workload week navigation">
      <button type="button" className="outline" disabled={week <= shiftDate(current,-3640)} onClick={() => changeWeek(shiftDate(week,-7))}>Previous week</button>
      <p aria-live="polite">{weekLabel(week)}</p>
      <button type="button" className="outline" disabled={week >= shiftDate(current,3640)} onClick={() => changeWeek(shiftDate(week,7))}>Next week</button>
      {week !== current && <button type="button" className="outline" onClick={() => changeWeek(current)}>Current week</button>}
    </div>
    {query.isPending && <p role="status">Loading workload</p>}
    {query.isError && <div role="alert">Could not refresh workload. <button type="button" className="outline" onClick={() => void query.refetch()}>Retry workload</button></div>}
    {data && <>
      {group ? <label>Production group<select aria-label="Production group" value={group.id} onChange={(event) => setSelected(event.target.value)}>{groupOptions(true)}</select></label> :
        <p>Capacity not set. Create a production group to start planning.</p>}
      {summary && group && <>
        <dl className="calendar-entries workload-summary">
          {[["Weekly capacity", summary.capacity], ["Confirmed pending work", summary.pending], ["Available capacity", summary.available], ["Overbooked units", summary.overbooked]].map(([label,value]) =>
            <div className="record" key={label}><dt>{label}</dt><dd>{value === null ? "Capacity not set" : String(value)}{typeof value === "number" && " " + group.unit}</dd></div>)}
        </dl>
        {summary.capacity !== null && summary.capacity > 0 && <label>Capacity used <progress max={summary.capacity} value={Math.min(summary.pending,summary.capacity)} /> {summary.pending} of {summary.capacity} {group.unit}</label>}
        {!!summary.overbooked && <p role="status">{summary.overbooked} {group.unit} above configured weekly capacity.</p>}
        {settings?.note && <p>{settings.note}</p>}
        {summary.incomplete && <IncompleteWorkload />}
        <h3>Confirmed production</h3>
        {summary.confirmed.length ? orders(summary.confirmed) : <p>No pending production for this group and week.</p>}
      </>}
      {data.groups.length > 1 && <section className="market-stack"><h3>Group overview</h3>
        <ul>{data.groups.map((entry) => {
          const result = weekCapacity(data, entry.id, week);
          return <li key={entry.id}>{entry.name}{!entry.active && " (inactive)"} · {result.pending} {entry.unit} pending · {result.capacity === null ? "Capacity not set" : result.capacity + " capacity"}</li>;
        })}</ul>
      </section>}
      {data.items.some((item) => !item.groupId) && <section className="market-stack"><h3>Needs Classification</h3>{orders(data.items.filter((item) => !item.groupId), true)}</section>}
      {data.items.some((item) => item.groupId === group?.id && !!item.groupId && !item.week) &&
        <section className="market-stack"><h3>Unscheduled</h3>{orders(data.items.filter((item) => item.groupId === group?.id && !item.week))}</section>}
      {canManage && <>
        {settingsPanel("Create production group", <form className="market-stack"
          onSubmit={(event) => save(event,"seller_capacity_groups","id",(values) => ({name: values.get("name"),unit: values.get("unit")}),"Production group created.")}>
          <label>Group name<input name="name" maxLength={100} required /></label>
          <label>Group unit<input name="unit" maxLength={40} required /></label>
          <button className="button" disabled={mutation.pending}>Create group</button>
        </form>)}
        {group && <>
          {settingsPanel("Edit production group", <form className="market-stack" key={group.id + group.name + group.unit + group.active}
            onSubmit={(event) => save(event,"seller_capacity_groups","id",(values) => ({id: group.id,name: values.get("name"),unit: values.get("unit"),active: values.has("active")}),"Production group updated.")}>
            <label>Group name<input name="name" defaultValue={group.name} maxLength={100} required /></label>
            <label>Group unit<input name="unit" defaultValue={group.unit} maxLength={40} required /></label>
            <label className="check"><input type="checkbox" name="active" defaultChecked={group.active} /> Active group</label>
            <button className="button" disabled={mutation.pending}>Update group</button>
          </form>)}
          {settingsPanel("Manage Weekly Capacity", <form className="market-stack" key={group.id + week + settings?.capacity_units + settings?.note}
            onSubmit={(event) => save(event,"seller_weekly_capacities","business_id,group_id,week_start",
              (values) => ({group_id: group.id, week_start: week, capacity_units: Number(values.get("capacity")), note: values.get("note")}),"Weekly capacity saved.")}>
            <p>{group.name} · {weekLabel(week)}</p>
            <label>Weekly capacity quantity<input name="capacity" type="number" min="0" max="1000000" defaultValue={settings?.capacity_units} required /></label>
            <label>Operational note<textarea name="note" defaultValue={settings?.note} maxLength={500} /></label>
            <button className="button" disabled={mutation.pending}>Save weekly capacity</button>
          </form>)}
          {!!catalogue.data?.length && settingsPanel("Classify catalogue products", <form className="market-stack" key={group.id}
            onSubmit={(event) => save(event,"seller_product_capacity_groups","business_id,product_id",
              (values) => ({group_id: group.id,product_id: values.get("product")}),"Product classification saved.")}>
            <label>Product for {group.name}<select name="product" required defaultValue=""><option value="">Select a product</option>
              {catalogue.data.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label><button className="button" disabled={mutation.pending}>Save product classification</button>
          </form>)}
        </>}
      </>}
      {mutation.feedback}
    </>}
  </section>;
}
