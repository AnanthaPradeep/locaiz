import { HomeCollection } from "./home-collection";
import { useLocale } from "./i18n";
import { ListingCard } from "./listing-card";
import { useMarketSession } from "./market-account";
import { marketClient } from "./market-foundation";
import { recentProducts } from "./recent-history";
import { useDemo } from "./store";

export function RecentlyViewed() {
  const { t } = useLocale();
  const session = useMarketSession();
  const account = session?.user.id;
  const recent = useDemo((state) => account ? state.recentByAccount[account] : state.recent);
  const includeAlertSample = useDemo((state) => state.includeAlertSample);
  const clear = useDemo((state) => state.clearRecent);
  const items = recentProducts(recent ?? [], includeAlertSample);
  if ((marketClient && session === undefined) || !items.length) return null;
  const title = t("Recently viewed");
  return <section className="home-section" aria-labelledby="recently-viewed-title">
    <div className="section-heading">
      <h2 id="recently-viewed-title">{title}</h2>
      <button type="button" className="outline" onClick={() => {
        clear(account);
        document.getElementById("trending-finds-title")?.focus();
      }}>{t("Clear history")}</button>
    </div>
    <HomeCollection label={title} layout="products"
      items={items.map((item) => ({ id: item.id, content: <ListingCard item={item} /> }))} />
  </section>;
}
