import { Fragment, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Package } from "lucide-react";
import { Link } from "react-router-dom";
import { HomeCollection } from "./home-collection";
import { useLocale } from "./i18n";
import { ListingCard } from "./listing-card";
import { useMarketSession } from "./market-account";
import { marketClient, signMarketFile } from "./market-foundation";
import { normalizeRecent, recentProducts } from "./recent-history";
import { recentPublishedProducts, type RecentPublishedProduct } from "./recent-published-products";
import { useDemo } from "./store";

export function useRecordRecentProduct(product: string | undefined) {
  const session = useMarketSession();
  const account = session?.user.id;
  const ready = !marketClient || session !== undefined;
  const visit = useDemo((state) => state.visit);
  useEffect(() => {
    if (ready && product) visit(product, account);
  }, [ready, product, account, visit]);
}

function RecentPublishedCard({ item }: { item: RecentPublishedProduct }) {
  const photo = item.market_media[0];
  const image = useQuery({
    queryKey: ["market", "public-media", photo?.object_name],
    queryFn: () => signMarketFile(photo!.object_name),
    enabled: !!photo,
    staleTime: 30_000,
    retry: false,
  });
  return <article className="listing-card">
    <div className="card-media">
      {photo && image.data ? <img src={image.data} alt={photo.alt_text || ""} width={600} height={450} loading="lazy" /> :
        <Package size={42} strokeWidth={1.15} aria-hidden="true" />}
    </div>
    <div className="card-copy">
      {item.sourcing_categories && <small>{item.sourcing_categories.name}</small>}
      <Link className="card-product-link" to={"/listing/shop/" + encodeURIComponent(item.id)}>
        <strong>{item.name}</strong><ArrowUpRight size={15} aria-hidden="true" />
      </Link>
    </div>
  </article>;
}

export function RecentlyViewed({ layout = "home", exclude }: {
  layout?: "home" | "pdp" | "account"; exclude?: string;
} = {}) {
  const { t } = useLocale();
  const session = useMarketSession();
  const account = session?.user.id;
  const ready = !marketClient || session !== undefined;
  const recent = useDemo((state) => account ? state.recentByAccount[account] : state.recent);
  const includeAlertSample = useDemo((state) => state.includeAlertSample);
  const clear = useDemo((state) => state.clearRecent);
  const container = useRef<HTMLElement>(null);
  const ids = ready ? normalizeRecent(recent).filter(id => id !== exclude) : [];
  const publishedIds = ids.filter(id => id.startsWith("market-"));
  const published = useQuery({
    queryKey: ["market", "recent-published-products", publishedIds],
    queryFn: () => recentPublishedProducts(publishedIds),
    enabled: !!marketClient && publishedIds.length > 0,
  });
  const cards = new Map(recentProducts(ids, includeAlertSample).map(item =>
    [item.id, <ListingCard item={item} />]));
  if (!published.isError) {
    for (const item of published.data ?? []) cards.set(item.id, <RecentPublishedCard item={item} />);
  }
  const items = ids.flatMap(id => {
    const content = cards.get(id);
    return content ? [{ id, content }] : [];
  });
  if (layout !== "account" && !items.length) return null;
  const title = t("Recently viewed");
  const clearButton = ids.length > 0 && layout !== "pdp" && <button type="button" className="outline" onClick={() => {
    clear(account);
    if (layout === "home") document.getElementById("trending-finds-title")?.focus();
    else container.current?.focus();
  }}>{t("Clear history")}</button>;
  return <section ref={container} tabIndex={layout === "account" ? -1 : undefined} aria-label={title}
    className={layout === "account" ? "market-stack" : layout === "pdp" ? "home-section pdp-shelf" : "home-section"}>
    {layout === "account" ? clearButton :
      <div className="section-heading"><h2>{title}</h2>{clearButton}</div>}
    {items.length > 0 ? layout === "account"
      ? <div className="product-grid">{items.map(({id,content}) => <Fragment key={id}>{content}</Fragment>)}</div>
      : <HomeCollection label={title} layout="products" items={items} /> :
      !ready || published.isLoading ? <p role="status">Loading recently viewed products</p> :
        published.isError ? <button type="button" className="outline" onClick={() => void published.refetch()}>
          Retry recently viewed products
        </button> : <p className="record">No products viewed yet. <Link to="/shop">Browse the shop</Link>.</p>}
  </section>;
}
