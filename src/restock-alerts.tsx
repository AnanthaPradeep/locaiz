import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { marketClient, signMarketFile } from "./market-foundation";
import { useMarketSession } from "./market-account";
import { restockHref } from "./restock-model";

type Alert = {
  id: string;
  product_id: string;
  variant_id: string;
  product_name: string;
  variant_name: string;
  status: "active" | "notified";
  created_at: string;
  notified_at: string | null;
  read_at: string | null;
};

function useAlerts() {
  const user = useMarketSession()?.user.id;
  const key = ["market", "restock", user];
  const alerts = useQuery({
    queryKey: key,
    enabled: Boolean(user),
    refetchInterval: 15000,
    queryFn: async () => {
      const { data, error } = await marketClient!.from("market_restock_subscriptions")
        .select("id,product_id,variant_id,product_name,variant_name,status,created_at,notified_at,read_at")
        .eq("user_id", user!).in("status", ["active", "notified"])
        .order("created_at", { ascending: false }).overrideTypes<Alert[], { merge: false }>();
      if (error) throw error;
      return data;
    },
  });
  return { user, key, alerts };
}

function useAvailability(product: string, variant: string) {
  return useQuery({
    queryKey: ["market", "variant-availability", product, variant],
    enabled: Boolean(product && variant),
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await marketClient!.rpc("variant_availability", {
        p_product: product, p_variant: variant,
      });
      if (error) throw error;
      return data as "unknown" | "available" | "sold_out";
    },
  });
}

function useManageAlert(key: unknown[]) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "cancel" | "read" }) => {
      const { error } = await marketClient!.rpc("manage_variant_restock", { p_id: id, p_action: action });
      if (error) throw error;
    },
    onSuccess: () => cache.invalidateQueries({ queryKey: key }),
  });
}

export function VariantRestock({ product, variant, label, fromNotification }: { product: string; variant: string; label: string; fromNotification: boolean }) {
  const cache = useQueryClient();
  const { user, key, alerts } = useAlerts();
  const availability = useAvailability(product, variant);
  const manage = useManageAlert(key);
  const subscribe = useMutation({
    mutationFn: async () => {
      const { data, error } = await marketClient!.rpc("subscribe_variant_restock", { p_product: product, p_variant: variant });
      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await Promise.all([cache.invalidateQueries({ queryKey: key }), availability.refetch()]);
    },
  });
  const active = alerts.data?.find(row=>row.status==="active" && row.product_id===product && row.variant_id===variant);
  const status = availability.data;
  return <div className="market-stack">
    <p role="status">{availability.isError ? "Current availability could not be confirmed." :
      availability.isFetching ? "Checking current availability." :
      status==="available" ? label + " is available." : status==="sold_out" ?
      label + (fromNotification ? " is currently out of stock again." : " is out of stock.") :
      "Stock availability is not confirmed. Ask the supplier."}</p>
    {active ? <div className="actions">
      <p role="status">Alert saved for {label}</p>
      <button className="outline" disabled={manage.isPending} onClick={()=>manage.mutate({id:active.id,action:"cancel"})}>Cancel alert</button>
    </div> : status==="sold_out" && !availability.isFetching && !availability.isError &&
      (user ? <button className="outline" disabled={subscribe.isPending} onClick={()=>subscribe.mutate()}>Notify me when back</button> :
        <Link className="outline" to={"/account/sign-in?" + new URLSearchParams({ restockProduct: product, restockVariant: variant })}>Sign in to save alert</Link>)}
    {manage.isSuccess && !active && <p role="status">Restock alert cancelled.</p>}
    {(subscribe.isError || manage.isError || alerts.isError) && <p role="alert">Could not update or load your alert. Please retry.</p>}
  </div>;
}

function RestockImage({ product }: { product: string }) {
  const image = useQuery({
    queryKey: ["market","restock-image",product],
    queryFn: async () => {
      const { data, error } = await marketClient!.from("market_media").select("object_name")
        .eq("product_id",product).order("object_name").limit(1).maybeSingle();
      if (error) throw error;
      return data ? signMarketFile(data.object_name) : null;
    },
    staleTime: 30000,
  });
  return image.data ? <img src={image.data} alt="" width={96} height={72} loading="lazy" /> : null;
}

function RestockAlertCard({ row, queryKey }: { row: Alert; queryKey: unknown[] }) {
  const availability = useAvailability(row.product_id, row.variant_id);
  const manage = useManageAlert(queryKey);
  return <article className="record market-stack">
    <RestockImage product={row.product_id} />
    <h4>{row.product_name}</h4>
    <p>{row.variant_name}{row.status==="notified" ? " was back in stock at the time of this alert." : " · " +
      (availability.data==="sold_out" ? "Out of stock" : availability.data==="available" ? "Available" : "Availability unconfirmed")}</p>
    <time dateTime={row.notified_at ?? row.created_at}>{new Date(row.notified_at ?? row.created_at).toLocaleString()}</time>
    <div className="actions">
      <Link to={restockHref(row.product_id, row.variant_id,row.status==="notified")}
        onClick={()=>{ if (row.status==="notified" && !row.read_at) manage.mutate({id:row.id,action:"read"}); }}>View product</Link>
      {row.status==="active" ?
        <button className="outline" disabled={manage.isPending} onClick={()=>manage.mutate({id:row.id,action:"cancel"})}>Cancel alert</button> :
        row.read_at ? <span>Read</span> :
          <button className="outline" disabled={manage.isPending} onClick={()=>manage.mutate({id:row.id,action:"read"})}>Mark as read</button>}
    </div>
    {manage.isError && <p role="alert">Could not update this alert. Please retry.</p>}
  </article>;
}

export function RestockAlerts() {
  const { user, key, alerts } = useAlerts();
  if (!user) return null;
  return <section className="market-stack" aria-label="Restock Alerts">
    <h2>Restock Alerts</h2>
    {alerts.isPending && <p role="status">Loading restock alerts</p>}
    {alerts.isError && <button className="outline" onClick={()=>void alerts.refetch()}>Retry restock alerts</button>}
    {alerts.data && (["active","notified"] as const).map(status=>{
      const rows = alerts.data.filter(row=>row.status===status);
      return <section className="market-stack" key={status}>
        <h3>{status==="active" ? "Active Restock Alerts" : "Restock Notifications"}</h3>
        {rows.length ? rows.map(row=><RestockAlertCard key={row.id} row={row} queryKey={key} />) :
          <p>{status==="active" ? "No active restock alerts." : "No restock notifications yet."}</p>}
      </section>;
    })}
  </section>;
}
