import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { PdpLayout } from "./pdp-layout";
import { jumpToPdpSection,PdpSectionJump } from "./pdp-content";
import { ProductQuestions } from "./product-qa";
import { BoxDetails, BoxSummary, boxSectionId, usePublishedPackage } from "./pdp-box-contents";
import { PdpDescription, PdpDetailNav, PdpFacts, PdpGalleryControls, PdpSection } from "./pdp-content";
import { AvailableVariantLinks, ProductShare, SharedVariantUnavailable } from "./product-share-control";
import { requestedProductVariant } from "./product-share";
import { RecentlyViewed, useRecordRecentProduct } from "./recently-viewed";
import { VariantRestock } from "./restock-alerts";
import { VariantComparison } from "./variant-comparison-dialog";
import { OfferComparison } from "./offer-comparison-dialog";
import { buyingQuantity, offerEnquiryHref } from "./offer-comparison";
import { publishedVariantOffers } from "./published-buying-offers";
import { intentParams, parseIntent } from "./buyer-intent";
import { destinationFromParams,deliveryParams } from "./landed-cost";
import { FulfilmentDetails } from "./fulfilment-details";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { findRegionalCraft, regionalDirectoryHref, regionalRequestHref } from "./regional-crafts";
import { useQuery } from "@tanstack/react-query";
import { Page } from "./page";
import { useMarketMutation, useMarketSession } from "./market-account";
import {
  formText,
  marketAction,
  marketClient,
  signMarketFile,
  trustLabels,
} from "./market-foundation";
import { PdpReviewRating, PublicReviews } from "./market-reviews";
import { StorefrontStory } from "./market-storefront";
import { formatMinor } from "./sourcing/catalog";
import { publishedCatalogue, publishedPageSize } from "./sourcing/repository";
import { SaveMakerButton } from "./saved-maker-list";
import { connectedMaker } from "./sourcing/saved-maker-context";

function Media({ path, alt }: { path: string; alt: string }) {
  const image = useQuery({
    queryKey: ["market", "public-media", path],
    queryFn: () => signMarketFile(path),
    staleTime: 30000,
    retry: false,
  });
  return image.data ? (
    <img
      className="market-photo"
      src={image.data}
      alt={alt}
      width={600}
      height={450}
      loading="lazy"
    />
  ) : null;
}

export function ConnectedResults({ params }: { params: URLSearchParams }) {
  const browseViewer = useMarketSession()?.user.id;
  const page = Number(params.get("connectedPage"));
  const keyword = (params.get("q") ?? "").trim().slice(0, 120);
  const categories = params.getAll("category");
  const results = useQuery({
    queryKey: [
      "market",
      "public-offers",
      keyword,
      categories,
      page,
      params.get("sort"),
    ],
    queryFn: () =>
      publishedCatalogue(marketClient!).offers({
        keyword,
        categoryNames: categories,
        marketplaceOnly: true,
        page,
        order: "newest",
      }),
    enabled: !!marketClient,
  });
  const currentOffers = results.data?.items;
  useEffect(() => {
    if (!browseViewer || !keyword || !currentOffers?.length) return;
    const productIds = [...new Set(currentOffers.map(offer => offer.product_id))];
    void marketClient?.rpc("record_search_page", { products: productIds }).then(() => undefined);
  }, [browseViewer, keyword, currentOffers]);
  const update = (page: number) => {
    const next = new URLSearchParams(params);
    next.set("connectedPage", String(page));
    return "?" + next;
  };
  if (!marketClient) return null;
  return (
    <section
      aria-label="Published marketplace listings"
      className="market-stack"
    >
      <h2>Published marketplace listings</h2>
      {results.isPending && <p role="status">Loading published listings</p>}
      {results.isError && (
        <button className="outline" onClick={() => void results.refetch()}>
          Retry published listings
        </button>
      )}
      {results.isSuccess && (
        <>
          <p>{results.data.total} published offers</p>
          <div className="market-grid">
            {results.data.items.map((offer) => (
              <article className="record market-stack" key={offer.id}>
                <h3>
                  <Link to={"/listing/shop/" + offer.product_id}>
                    {offer.sourcing_variants.sourcing_products.name}
                  </Link>
                </h3>
                <Link to={"/supplier/" + offer.sourcing_businesses.id}>
                  {offer.sourcing_businesses.name}
                </Link>
                <p>
                  {offer.unit_price_minor === null
                    ? "Quote required"
                    : formatMinor(offer.unit_price_minor, offer.currency)}{" "}
                  / MOQ {offer.minimum_quantity}
                </p>
                <FulfilmentDetails compact shippingCountries={offer.shipping_countries} pickup={Boolean(offer.pickup_id)} />
              </article>
            ))}
          </div>
          {results.data.total > publishedPageSize && (
            <nav aria-label="Published marketplace pages" className="actions">
              {results.data.page > 1 && (
                <Link className="outline" to={update(results.data.page - 1)}>
                  Previous published page
                </Link>
              )}
              <span>Page {results.data.page}</span>
              {results.data.page * publishedPageSize < results.data.total && (
                <Link className="outline" to={update(results.data.page + 1)}>
                  Next published page
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}

type PublicProduct = {
  id: string;
  name: string;
  description: string;
  owner_business_id: string | null;
  sourcing_businesses: {name:string;published:boolean;trust_state:string}|null;
  market_media: { object_name: string; alt_text: string }[];
  sourcing_variants: { id: string; name: string; specifications: Record<string,unknown> }[];
  sourcing_categories: { name: string };
};
function PublishedGallery({item}: {item:PublicProduct}) {
  const [index,setIndex]=useState(0);
  const [failed,setFailed]=useState("");
  const touchStart=useRef<number|null>(null);
  const image=item.market_media[index];
  const media=useQuery({
    queryKey:["market","public-media",image?.object_name],
    queryFn:()=>signMarketFile(image.object_name),
    staleTime:30000,retry:false,enabled:!!image,
  });
  const src=media.data===failed ? undefined : media.data;
  const alt=image?.alt_text || item.name;
  function move(step:number) {
    const count=item.market_media.length;
    setIndex((value)=>(value+step+count)%count);
  }
  return <div className="pdp-photo-stack">
    {src ? <Dialog.Root>
      <Dialog.Trigger className="commerce-gallery-trigger" aria-label="Enlarge product image"
        onKeyDown={event=>{
          if (item.market_media.length < 2 || !["ArrowLeft","ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          move(event.key==="ArrowLeft" ? -1 : 1);
        }}
        onTouchStart={event=>{touchStart.current=event.touches[0]?.clientX ?? null;}}
        onTouchEnd={event=>{
          const start=touchStart.current;
          touchStart.current=null;
          const end=event.changedTouches[0]?.clientX;
          if (item.market_media.length>1 && start!==null && end!==undefined && Math.abs(end-start)>45)
            move(end<start ? 1 : -1);
        }}>
        <img className="detail-image" src={src} alt={alt} width={600} height={450} onError={()=>setFailed(src)} />
      </Dialog.Trigger>
      <Dialog.Portal><Dialog.Overlay className="overlay" /><Dialog.Content className="dialog commerce-gallery">
        <Dialog.Title>{item.name}</Dialog.Title><Dialog.Description>Enlarged product image</Dialog.Description>
        <img src={src} alt={alt} onError={()=>setFailed(src)} />
        {item.market_media.length>1 && <div className="actions">
          <button className="outline" onClick={()=>move(-1)}>Previous photo</button>
          <button className="outline" onClick={()=>move(1)}>Next photo</button>
        </div>}
        <Dialog.Close className="outline">Close image</Dialog.Close>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root> : <div className="record pdp-image-placeholder" role="status">{image && media.isPending ? "Loading product image" : "Product image unavailable"}</div>}
    <PdpGalleryControls index={index} count={item.market_media.length} select={setIndex} move={move}
      thumbnail={position=><Media path={item.market_media[position].object_name} alt="" />} />
  </div>;
}
export function PublishedProduct({ id }: { id: string }) {
  const [params,setParams] = useSearchParams();
  const viewer = useMarketSession()?.user.id;
  const product = useQuery({
    queryKey: ["market", "public-product", id],
    queryFn: async () => {
      const { data, error } = await marketClient!
        .from("sourcing_products")
        .select(
          "id,name,description,owner_business_id,sourcing_businesses!owner_business_id(name,published,trust_state),market_media(object_name,alt_text),sourcing_variants(id,name,specifications),sourcing_categories(name)",
        )
        .eq("id", id)
        .eq("publication_state", "published")
        .maybeSingle()
        .overrideTypes<PublicProduct, { merge: false }>();
      if (error) throw error;
      return data;
    },
    enabled: !!marketClient,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const published = Boolean(product.data);
  useEffect(() => {
    if (viewer && published) void marketClient?.rpc("record_product_view", {product:id}).then(() => undefined);
  }, [viewer,published,id]);
  const requestedSku=requestedProductVariant(params,id);
  const requestedVariant=product.data?.sourcing_variants.find(entry=>entry.id===requestedSku);
  const requestedComparison=params.get("compareOffers")==="1";
  const missingVariant=requestedSku!==null && !requestedVariant;
  useRecordRecentProduct(product.isSuccess && product.isFetchedAfterMount && published && !missingVariant ? id : undefined);
  const variant=requestedVariant ?? (missingVariant ? undefined : product.data?.sourcing_variants[0]);
  const offers = useQuery({
    queryKey: ["market", "public-product-offers", id, variant?.id],
    queryFn: () => publishedVariantOffers(id,variant!.id),
    enabled: !!marketClient && !!variant,
    refetchOnMount:"always",
    refetchOnWindowFocus:"always",
  });
  const chosenOffer=params.get("boxOffer");
  const packageOffers=offers.isError ? [] : (offers.data?.comparison ?? []).filter(offer=>offer.accepting);
  const exactOffer=packageOffers.find(offer=>offer.id===chosenOffer);
  const contents=usePublishedPackage(id,variant?.id,exactOffer?.id ?? null);
  const checkingOffer=!!chosenOffer && !offers.isFetched;
  const boxPending=checkingOffer || contents.isPending;
  const boxError=contents.isError || (!!chosenOffer && offers.isError);
  function selectBoxOffer(offer:string) {
    const next=new URLSearchParams(params);
    if(offer) next.set("boxOffer",offer); else next.delete("boxOffer");
    next.delete("qaTarget");
    next.delete("qaTopic");
    setParams(next,{replace:true});
  }
  if (product.isPending)
    return (
      <Page title="Product">
        <p role="status">Loading published product</p>
      </Page>
    );
  if (product.isError)
    return (
      <Page title="Product">
        <button className="outline" onClick={() => void product.refetch()}>
          Retry product
        </button>
      </Page>
    );
  const item = product.data;
  if (!item)
    return (
      <Page title="Product unavailable">
        <Link to="/shop">Back to Shop</Link>
      </Page>
    );
  if (missingVariant)
    return <Page title={item.name}>
      <SharedVariantUnavailable product={id} variants={item.sourcing_variants} />
      <Link className="text-link" to="/shop">Back to Shop</Link>
    </Page>;
  function selectVariant(idToSelect:string) {
    const next=new URLSearchParams(params);
    next.set("item",id);
    next.set("sku",idToSelect);
    next.delete("restocked");
    next.delete("compareOffers");
    next.delete("boxOffer");
    next.delete("qaTarget");
    next.delete("qaTopic");
    setParams(next);
  }
  const selectedOffers = offers.isError ? [] : offers.data?.items ?? [];
  const maker = selectedOffers[0]?.sourcing_businesses.name;
  const intent=parseIntent(params);
  const initialQuantity=buyingQuantity(params.get("qty")) ?? 1;
  const comparison=offers.isError ? [] : offers.data?.comparison ?? [];
  const prices = selectedOffers.filter(offer=>offer.unit_price_minor!==null);
  const specs = Object.entries(variant?.specifications ?? {}).flatMap(([label,value])=>
    typeof value==="string" || typeof value==="number" ? [[label,String(value)] as const] : []);
  return (
    <Page title={item.name} customHeading>
      <Link className="text-link" to="/shop">Back to Shop</Link>
      <PdpLayout gallery={<PublishedGallery key={item.id} item={item} />}
        purchase={<div className="pdp-purchase-controls">
        <span className="eyebrow">{item.sourcing_categories?.name}</span>
        <h1>{item.name}</h1>
        <PdpReviewRating product={id} />
        {maker && <p className="pdp-maker">{maker}</p>}
        <p className="pdp-offer-summary">{offers.isError ? "Published prices could not be confirmed." :
          variant && offers.isPending ? "Checking published prices." :
          prices.length===1 && selectedOffers.length===1
          ? formatMinor(prices[0].unit_price_minor!,prices[0].currency) + " per unit"
          : prices.length ? "See offer prices" : "Quote required"}</p>
        {variant ? <>
          <label>Variant
            <select aria-label="Variant" value={variant.id} onChange={event=>selectVariant(event.target.value)}>
              {item.sourcing_variants.map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          <VariantRestock key={JSON.stringify([id,variant.id])} product={id} variant={variant.id} label={variant.name}
            fromNotification={params.get("restocked")==="1"}
            soldOutAlternatives={<AvailableVariantLinks product={id}
              variants={item.sourcing_variants.filter(entry=>entry.id!==variant.id)} />} />
          <VariantComparison product={id} name={item.name} selected={variant.id} choose={selectVariant} supplier={item.owner_business_id}
            variants={item.sourcing_variants.map(entry=>({id:entry.id,name:entry.name,attributes:entry.specifications}))} />
          <PdpSectionJump id="pdp-questions" label="Questions about this variant?" />
          <BoxSummary box={boxPending || boxError ? null : contents.data} pending={boxPending} error={boxError} />
        </> : <p>Confirm price and availability with the supplier.</p>}
        {item.owner_business_id && <div className="actions pdp-buy-actions">
          <Link className="button" to={"/account/journey?" + new URLSearchParams({supplier:item.owner_business_id,product:item.id,...(variant ? {variant:variant.id} : {})})}>Start product enquiry</Link>
          <Link className="outline" to={"/supplier/" + item.owner_business_id}>Supplier Trust Passport</Link>
        </div>}
        {variant && <ProductShare key={JSON.stringify([id,variant.id])} product={id} variant={variant.id}
          productName={item.name} variantName={variant.name} />}
        </div>}
        details={<>
        <PdpDetailNav sections={[
          ...(item.description ? [["pdp-description","Description"]] as const : []),
          ...(specs.length ? [["pdp-specifications","Specifications"]] as const : []),
          ...(variant ? [[boxSectionId,"Box contents"]] as const : []),
          ...(selectedOffers.length ? [["pdp-delivery","Delivery & pickup"]] as const : []),
        ]} />
        {item.description && <PdpSection id="pdp-description" title="Description"><PdpDescription text={item.description} /></PdpSection>}
        {!!specs.length && <PdpSection id="pdp-specifications" title="Product specifications"><PdpFacts facts={specs} /></PdpSection>}
        {variant && <BoxDetails box={boxPending || boxError ? null : contents.data} variant={variant.name}
          pending={boxPending} error={boxError} offerName={exactOffer?.name}
          offerUnavailable={!!chosenOffer && offers.isSuccess && !exactOffer}
          retry={()=>{void contents.refetch();if(chosenOffer) void offers.refetch();}}
          ask={origin=>{
            const next=new URLSearchParams(params);
            next.set("qaTopic","box");
            const recipient=exactOffer?.id ?? (item.sourcing_businesses?.trust_state==="verified" ? item.owner_business_id : null);
            if(recipient) next.set("qaTarget",recipient); else next.delete("qaTarget");
            setParams(next,{replace:true});
            jumpToPdpSection(origin,"pdp-questions");
          }} />}
        {!!selectedOffers.length && <PdpSection id="pdp-delivery" title="Delivery & pickup">
          <p>Delivery and pickup terms depend on the selected supplier offer.</p>
          {selectedOffers.map(offer=><details className="pdp-disclosure" key={offer.id}>
            <summary>{offer.method} delivery terms</summary>
            <FulfilmentDetails productionDays={offer.lead_days} shippingCountries={offer.shipping_countries} pickup={Boolean(offer.pickup_id)} />
          </details>)}
        </PdpSection>}
        </>} />
      <section className="commerce-buying">
        <div className="pdp-offer-heading">
          <h2>Where &amp; how to buy</h2>
          {variant && offers.data && (!requestedComparison || offers.isFetchedAfterMount) &&
            <OfferComparison key={variant.id} productName={item.name} variantName={variant.name}
            offers={comparison} initialQuantity={initialQuantity} destination={intent.country}
            refresh={()=>offers.refetch({throwOnError:true})}
            initiallyOpen={requestedComparison}
            initialLocation={destinationFromParams(params)}
            saveContext={{product:id,variant:variant.id}}
            enquiry={(offer,requested,location,mode)=>{
              const context=intentParams(intent);
              if(location) deliveryParams(location,mode).forEach((value,key)=>context.set(key,value));
              else if(mode==="pickup") context.set("deliveryMode",mode);
              return offerEnquiryHref(offer,id,variant.id,requested,context);
            }} />}
        </div>
        {offers.isError && <button type="button" className="outline" onClick={()=>void offers.refetch()}>Retry offers</button>}
        {variant && offers.isPending && <p role="status">Checking published offers</p>}
        {(!variant || offers.isSuccess) && !selectedOffers.length && <p>No published offers are available for this variant.</p>}
        {(packageOffers.length>0 || chosenOffer) && <label>Offer for package contents
          <select value={exactOffer?.id ?? ""} onChange={event=>selectBoxOffer(event.target.value)}>
            <option value="">Standard SKU contents</option>
            {packageOffers.map(offer=><option key={offer.id} value={offer.id}>{offer.name} · {offer.method}</option>)}
          </select>
        </label>}
        <div className="pdp-offer-grid">{selectedOffers.map((offer) => (
          <article className="record" key={offer.id}>
            <h3>
              {item.sourcing_variants.find((v) => v.id === offer.variant_id)
                ?.name ?? offer.variant_id}
            </h3>
            <p>
              {offer.method} / MOQ {offer.minimum_quantity} /{" "}
              {offer.unit_price_minor === null
                ? "Quote required"
                : formatMinor(offer.unit_price_minor, offer.currency)}
            </p>
            <p>{offer.sourcing_businesses.name} · {offer.lead_days==null ? "Lead time unconfirmed" : offer.lead_days+" day lead time"}</p>
            <FulfilmentDetails shippingCountries={offer.shipping_countries} pickup={Boolean(offer.pickup_id)} compact />
            {comparison.find(entry=>entry.id===offer.id && entry.accepting) && variant && (
              <Link
                className="outline"
                to={offerEnquiryHref({id:offer.id,supplier:offer.sourcing_businesses.id},id,variant.id,initialQuantity,intentParams(intent))}
              >
                Enquire about this variant
              </Link>
            )}
          </article>
        ))}</div>
      </section>
      <PublicReviews key={id} product={id} />
      <RecentlyViewed layout="pdp" exclude={id} />
      {variant && <ProductQuestions product={id} variant={variant.id}
        variantName={variant.name} category={item.sourcing_categories?.name ?? ""} quantity={initialQuantity}
        initialTarget={params.get("qaTarget") ?? exactOffer?.id} initialTopic={params.get("qaTopic")} recipients={[
          ...(item.owner_business_id && item.sourcing_businesses?.published && item.sourcing_businesses.trust_state==="verified" ?
            [{id:item.owner_business_id,name:item.sourcing_businesses.name}] : []),
          ...comparison.filter(offer=>offer.accepting).map(offer=>({id:offer.supplier,name:offer.name,method:offer.method,offer:offer.id})),
        ]} />}
    </Page>
  );
}

type Supplier = {
  id: string;
  name: string;
  description: string;
  roles: string[];
  trust_state: string;
  capabilities: string[];
  sourcing_places: { name: string; country_code: string | null };
  market_locations: {
    id: string;
    locality: string;
    country_code: string;
    pickup: boolean;
  }[];
};
export default function SupplierPassport() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const region = params.get("region");
  const craft = findRegionalCraft(region, params.get("craft"));
  const mutation = useMarketMutation();
  const session = useMarketSession();
  const business = useQuery({
    queryKey: ["market", "public-business", id],
    queryFn: async () => {
      const { data, error } = await marketClient!
        .from("sourcing_businesses")
        .select(
          "id,name,description,roles,trust_state,capabilities,sourcing_places!sourcing_businesses_base_id_fkey(name,country_code),market_locations(id,locality,country_code,pickup)",
        )
        .eq("id", id)
        .eq("published", true)
        .neq("trust_state", "restricted")
        .maybeSingle()
        .overrideTypes<Supplier, { merge: false }>();
      if (error) throw error;
      return data;
    },
    enabled: !!marketClient && /^[a-f0-9-]{36}$/i.test(id),
  });
  const offers = useQuery({
    queryKey: ["market", "passport-offers", id],
    queryFn: () => publishedCatalogue(marketClient!).offers({ businessId: id }),
    enabled: !!business.data,
  });
  const portfolio = useQuery({
    queryKey: ["market", "passport-media", id],
    queryFn: async () => {
      const { data, error } = await marketClient!
        .from("sourcing_products")
        .select("id,market_media(object_name,alt_text)")
        .eq("owner_business_id", id)
        .eq("publication_state", "published")
        .limit(4);
      if (error) throw error;
      return data.flatMap((product) => product.market_media).slice(0, 4);
    },
    enabled: !!business.data,
  });
  if (!marketClient)
    return (
      <Page title="Supplier Trust Passport">
        <p>Connected supplier passports are unavailable in Demo Mode.</p>
        <Link to="/sourcing">Browse Global Atlas</Link>
      </Page>
    );
  if (business.fetchStatus === "fetching")
    return (
      <Page title="Supplier Trust Passport">
        <p role="status">Loading supplier</p>
      </Page>
    );
  if (business.isError)
    return (
      <Page title="Supplier Trust Passport">
        <button className="outline" onClick={() => void business.refetch()}>
          Retry supplier
        </button>
      </Page>
    );
  if (!business.data)
    return (
      <Page title="Supplier unavailable">
        <Link to="/sourcing">Back to Global Atlas</Link>
      </Page>
    );
  const supplier = business.data;
  return (
    <Page
      title={supplier.name}
      label="SUPPLIER TRUST PASSPORT"
      intro={supplier.description}
    >
      <div className="market-stack">
        <StorefrontStory id={supplier.id} name={supplier.name} verified={supplier.trust_state === "verified"} />
        <section className="record">
          <SaveMakerButton maker={connectedMaker({
            id: supplier.id, name: supplier.name, types: supplier.roles,
            location: [supplier.sourcing_places?.name, craft?.state, supplier.sourcing_places?.country_code].filter(Boolean).join(", "),
            state: craft?.state, craft: craft?.craft ?? offers.data?.items[0]?.sourcing_variants.sourcing_products.name,
            minimum: craft ? undefined : offers.data?.items[0]?.minimum_quantity,
            custom: craft ? undefined : offers.data?.items[0]?.custom_order,
            pickup: supplier.market_locations.some(({ pickup }) => pickup) || undefined,
          }, supplier.trust_state === "verified", craft && region ? region : undefined)} />
          {craft && region && (
            <p>
              <Link to={regionalDirectoryHref(region, craft.craft)}>Back to regional makers</Link>
              {" · "}{craft.craft}
            </p>
          )}
          {supplier.trust_state === "verified" && <Link className="outline" to={craft && region
            ? regionalRequestHref(region, craft.craft, true, supplier)
            : "/account/journey?" + new URLSearchParams({ supplier: supplier.id })}>Request a quote</Link>}
          <h2>{trustLabels[supplier.trust_state] ?? "Unverified"}</h2>
          <p>
            {supplier.roles.join(", ")} /{" "}
            {[
              supplier.sourcing_places?.name,
              supplier.sourcing_places?.country_code,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
          <p>{supplier.capabilities.join(", ")}</p>
          <ul>
            {supplier.market_locations.map((location) => (
              <li key={location.id}>
                {location.locality}, {location.country_code}
                {location.pickup ? " / Pickup offered, stock unconfirmed" : ""}
              </li>
            ))}
          </ul>
        </section>
        <div className="market-grid">
          {portfolio.data?.map((media) => (
            <Media
              key={media.object_name}
              path={media.object_name}
              alt={media.alt_text}
            />
          ))}
        </div>
        <h2>Published offers</h2>
        {offers.data?.items.map((offer) => (
          <article className="record market-stack" key={offer.id}>
            <h3>
              <Link to={"/listing/shop/" + offer.product_id}>
                {offer.sourcing_variants.sourcing_products.name}
              </Link>
            </h3>
            <p>
              {
                offer.sourcing_variants.sourcing_products.sourcing_categories
                  ?.name
              }{" "}
              / {offer.method} / MOQ {offer.minimum_quantity}
            </p>
            <p>
              {offer.custom_order ? "Custom orders accepted" : null}
              {offer.pickup_id ? " / Pickup offered" : null}
            </p>
            {!!offer.shipping_countries?.length && (
              <p>Ships to {offer.shipping_countries.join(", ")}</p>
            )}
          </article>
        ))}
        <PublicReviews business={supplier.id} />
        {session ? (
          <form
            className="record form"
            onSubmit={(event) => {
              event.preventDefault();
              const complaint = formText(
                new FormData(event.currentTarget),
                "complaint",
              );
              void mutation.run(
                () => marketAction("report", { business: id, complaint }),
                "Report submitted for review.",
              );
            }}
          >
            <h2>Report business</h2>
            <label>
              Reason
              <textarea
                name="complaint"
                minLength={10}
                maxLength={2000}
                required
              />
            </label>
            <button className="outline" disabled={mutation.pending}>
              Submit report
            </button>
            {mutation.feedback}
          </form>
        ) : (
          <Link to="/account/sign-in">Sign in to report this business</Link>
        )}
      </div>
    </Page>
  );
}
