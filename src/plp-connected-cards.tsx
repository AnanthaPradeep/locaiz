import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Package } from "lucide-react";
import { Link } from "react-router-dom";
import { marketClient, signMarketFile } from "./market-foundation";
import { offerEnquiryHref } from "./offer-comparison";
import { cardVariants } from "./plp-card-model";
import { PdpRatingValue } from "./pdp-rating-value";
import { shareVariantPath } from "./product-share";
import { formatMinor } from "./sourcing/catalog";
import type { PublishedOffer } from "./sourcing/repository";
import { useVariantAvailability } from "./variant-availability";

type Preview = {
  id: string;
  market_media: { object_name: string; alt_text: string }[];
  sourcing_variants: { id: string; name: string; specifications: Record<string, unknown> }[];
};
type Rating = { product_id: string; review_count: number; average_rating: number };

export function groupPublishedOffers(offers: PublishedOffer[]) {
  const groups = new Map<string, PublishedOffer[]>();
  for (const offer of offers) {
    const group = groups.get(offer.product_id);
    if (group) group.push(offer);
    else groups.set(offer.product_id, [offer]);
  }
  return groups;
}

export function PlpConnectedCards({ offers, listView }: { offers: PublishedOffer[]; listView: boolean }) {
  const groups = groupPublishedOffers(offers);
  const ids = [...groups.keys()].sort();
  const preview = useQuery({
    queryKey: ["market", "plp-product-preview", ids], enabled: !!ids.length,
    queryFn: async () => {
      const { data, error } = await marketClient!.from("sourcing_products")
        .select("id,market_media(object_name,alt_text),sourcing_variants(id,name,specifications)")
        .in("id", ids).eq("publication_state", "published")
        .overrideTypes<Preview[], { merge: false }>();
      if (error) throw error;
      return data;
    },
  });
  const ratings = useQuery({
    queryKey: ["market", "plp-product-ratings", ids], enabled: !!ids.length, retry: false,
    queryFn: async () => {
      const { data, error } = await marketClient!.rpc("market_plp_review_summaries", { subject_products: ids });
      if (error) throw error;
      return Array.isArray(data) ? data as Rating[] : [];
    },
  });
  return <div className={listView ? "product-grid product-list" : "product-grid"}>
    {[...groups].map(([id, group]) => <PublishedCard key={id} offers={group}
      preview={preview.data?.find(item => item.id === id)} rating={ratings.data?.find(item => item.product_id === id)} />)}
  </div>;
}

function PublishedCard({ offers, preview, rating }: { offers: PublishedOffer[]; preview?: Preview; rating?: Rating }) {
  const [selected, setSelected] = useState("");
  const [expanded, setExpanded] = useState(false);
  const first = offers[0];
  const product = first.sourcing_variants.sourcing_products;
  const variants = preview?.sourcing_variants.length ? [...preview.sourcing_variants].sort((a, b) => a.name.localeCompare(b.name))
    : [...new Map(offers.map(offer => [offer.variant_id, { id: offer.variant_id, name: offer.sourcing_variants.name ?? offer.variant_id, specifications: {} }])).values()];
  const variant = variants.find(entry => entry.id === selected) ?? (variants.length === 1 ? variants[0] : undefined);
  const relevant = variant ? offers.filter(offer => offer.variant_id === variant.id) : offers;
  const exactOffer = variant && relevant.length === 1 ? relevant[0] : undefined;
  const availability = useVariantAvailability(first.product_id, variant?.id ?? "", !!variant);
  const href = (variant && shareVariantPath(first.product_id, variant.id)) || `/listing/shop/${encodeURIComponent(first.product_id)}`;
  const photo = preview?.market_media[0];
  const image = useQuery({
    queryKey: ["market", "public-media", photo?.object_name], enabled: !!photo,
    queryFn: () => signMarketFile(photo!.object_name), staleTime: 30_000, retry: false,
  });
  const specs = Object.entries(variant?.specifications ?? {}).flatMap(([key, value]) =>
    typeof value === "string" && value.trim() ? [`${key}: ${value}`] : []).slice(0, 2);
  const quote = exactOffer && offerEnquiryHref({ id: exactOffer.id, supplier: exactOffer.sourcing_businesses.id },
    exactOffer.product_id, exactOffer.variant_id, exactOffer.minimum_quantity, new URLSearchParams());

  return <article className="listing-card plp-card">
    <div className="card-media">{image.data ? <img src={image.data} loading="lazy" alt={photo?.alt_text || product.name} />
      : <Package size={42} aria-hidden="true" />}</div>
    <div className="card-copy">
      {product.sourcing_categories && <small>{product.sourcing_categories.name}</small>}
      <Link className="card-product-link" to={href}><strong>{product.name}</strong><ArrowUpRight size={15} aria-hidden="true" /></Link>
      {variants.length > 1 && <div className="plp-variant-options card-control" role="group" aria-label={`Options for ${product.name}`}>
        {cardVariants(variants, expanded).map(entry => <button type="button" className="outline" key={entry.id} aria-pressed={variant?.id === entry.id}
          onClick={() => setSelected(entry.id)}>{entry.name}</button>)}
        {!expanded && variants.length > 4 && <button type="button" className="outline" onClick={() => setExpanded(true)}>+{variants.length - 4} more</button>}
      </div>}
      {rating && <Link className="plp-rating-link card-control" to={href + "#pdp-verified-reviews"}
        aria-label={`Rated ${rating.average_rating} out of 5 based on ${rating.review_count} verified product reviews`}>
        <PdpRatingValue rating={rating.average_rating} count={rating.review_count} />
      </Link>}
      <b>{exactOffer ? exactOffer.unit_price_minor === null ? "Quote required" : `${formatMinor(exactOffer.unit_price_minor, exactOffer.currency)} / unit`
        : relevant.length ? "Offers available" : "Ask supplier"}</b>
      {!!specs.length && <small>{specs.join(" · ")}</small>}
      {exactOffer ? <>
        <Link className="card-control plp-supplier-link" to={`/supplier/${exactOffer.sourcing_businesses.id}`}>{exactOffer.sourcing_businesses.name}</Link>
        <small>{exactOffer.sourcing_businesses.sourcing_places?.name && `${exactOffer.sourcing_businesses.sourcing_places.name} · `}MOQ {exactOffer.minimum_quantity}{exactOffer.lead_days !== null ? ` · ${exactOffer.lead_days} days lead time` : ""}</small>
        <small>{[exactOffer.pickup_id && "Pickup offered", exactOffer.shipping_countries.length && `Ships to ${exactOffer.shipping_countries.join(", ")}`].filter(Boolean).join(" · ") || "Ask supplier about delivery"}</small>
      </> : <small>{relevant.length ? `${relevant.length} offers on this page` : "Ask supplier about this variant"}</small>}
      <small>{availability.data === "sold_out" ? "Out of stock" : availability.data === "available" ? "Stock available · confirm terms with supplier" : "Availability requires supplier confirmation"}</small>
      <div className="card-shopping-footer plp-card-actions">
        <Link className="button card-control plp-primary" to={availability.data === "sold_out" ? href : quote || href}>
          {availability.data === "sold_out" ? "Notify Me" : exactOffer ? exactOffer.custom_order ? "Request Custom Order" : "Request a Quote" : "View Buying Options"}
        </Link>
      </div>
    </div>
  </article>;
}
