import { useLocale } from "./i18n";
import {
  Heart,
  ArrowUpRight,
  Globe2,
  MapPin,
  Wrench,
  Package,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState } from "react";
import { asset, money, type Listing } from "./catalog";
import { useDemo } from "./store";
import { resolveMarketplaceImage } from "./marketplace-images";
import { SaveMakerButton } from "./saved-maker-list";
import { demoManufacturerMaker } from "./saved-makers";
import { cardVariants, listingVariantHref, resolveCardSelection } from "./plp-card-model";
import { PdpRatingValue } from "./pdp-rating-value";
import {
  availableCartUnits,
  retailVariants,
  type RetailVariant,
} from "./product-commerce";

const icons = { global: Globe2, nearby: MapPin, care: Wrench, together: Users };

function addOne(item: Listing, variant: RetailVariant) {
  return useDemo.getState().addCartVariant(item.id, variant.id, 1).ok;
}

export function ListingCard({
  item,
  quickView = false,
  recommendation,
  selectedVariant,
  selectVariant,
  compared,
  onCompare,
  viewed,
}: {
  item: Listing;
  quickView?: boolean;
  recommendation?: string;
  selectedVariant?: string;
  selectVariant?: (id: string) => void;
  compared?: boolean;
  onCompare?: () => void;
  viewed?: boolean;
}) {
  const saved = useDemo((state) => state.liked.includes(item.id));
  const toggleLike = useDemo((state) => state.toggleLike);
  const compactUrl = `/listing/${item.section}/${item.id}`;
  const Icon = icons[item.section as keyof typeof icons] || Package;
  const retail = item.section === "shop";
  const full = retail && quickView;
  const cart = useDemo(state => state.cart);
  const [expanded, setExpanded] = useState(false);
  const [feedback, setFeedback] = useState("");
  const options = useRef<HTMLDivElement>(null);
  const model = full ? resolveCardSelection(item, selectedVariant ?? "", cart) : undefined;
  const url = model?.url ?? compactUrl;
  const media = model?.image ?? resolveMarketplaceImage(item);
  const add = (variant: RetailVariant) => {
    const success = addOne(item, variant);
    setFeedback(success ? `Added 1 × ${item.name} (${variant.label}) to your demo cart.` : "No more units of this variant can be added.");
    return success;
  };
  return (
    <article className={full ? "listing-card plp-card" : "listing-card"}>
      <div className="card-media">
        {media ? (
          <img
            src={media.src}
            alt={media.alt}
            loading="lazy"
          />
        ) : (
          <Icon size={42} strokeWidth={1.15} aria-hidden="true" />
        )}
        {(media?.illustrative || full && viewed) && <span className="card-illustrative">{media?.illustrative ? "Illustrative" : "Previously viewed"}</span>}
      </div>
      <div className="card-copy">
        {recommendation && <small>{recommendation}</small>}
        <small>{item.manufacturer ? "Demo manufacturer" : item.category}</small>
        <Link className="card-product-link" to={url}>
          <strong>{item.name}</strong>
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
        <p>
          {item.detail}
          {item.distance && ` · ${item.distance} km`}
        </p>
        {model ? <>
          {model.variants.length > 1 && <div className="plp-variant-options card-control" ref={options} role="group" aria-label={`Options for ${item.name}`}>
            {cardVariants(model.variants, expanded).map(entry => <button className="outline" type="button" key={entry.id}
              aria-pressed={model.variant?.id === entry.id} onClick={() => { selectVariant?.(entry.id); setFeedback(""); }}>{entry.label}</button>)}
            {!expanded && model.variants.length > 4 && <button type="button" className="outline"
              onClick={() => setExpanded(true)}>+{model.variants.length - 4} more</button>}
          </div>}
          {model.rating && <Link className="plp-rating-link card-control" to={url + "#pdp-demo-reviews"}
            aria-label={`Rated ${model.rating.average_rating} out of 5 based on ${model.rating.review_count} sample reviews`}>
            <PdpRatingValue rating={model.rating.average_rating} count={model.rating.review_count} demo />
          </Link>}
          {model.price && <b>{model.price}</b>}
          {!!model.specs.length && <small className="catalogue-card-spec">{model.specs.join(" · ")}</small>}
          <p className="plp-buying-detail">{model.action.detail}</p>
          <div className="card-shopping-footer">
            <p className="card-feedback" role="status">{feedback}</p>
            <div className="plp-card-actions">
              {!item.quoteOnly && <ShoppingDialog item={item} url={url} variants={model.variants}
                available={model.variants.filter(entry => availableCartUnits(entry, cart) > 0)} mode="preview" onAdd={add}
                initialVariant={model.variant?.id} onSelect={selectVariant} exactSelection />}
              {model.nearby && model.remaining > 0 && <Link className="outline card-control" to={model.nearby}>Check Nearby Stock</Link>}
              {onCompare && <button className="outline card-control" type="button" aria-pressed={compared}
                aria-label={`Compare ${item.name}`} onClick={onCompare}>Compare</button>}
              {model.action.kind === "link" ? <Link className="button card-control plp-primary" to={model.action.href}>{model.action.label}</Link>
                : <button className="button card-control plp-primary" type="button"
                  disabled={model.action.kind === "cart" && model.action.disabled} onClick={event => {
                    if (model.action.kind === "choose") options.current?.querySelector("button")?.focus();
                    if (event.detail <= 1 && model.action.kind === "cart") add(model.action.variant);
                  }}>{model.action.label}</button>}
            </div>
          </div>
        </> : item.price !== undefined && <b>{money(item.price)}</b>}
        {item.section === "global" && item.manufacturer && (
          <div className="card-shopping"><SaveMakerButton maker={demoManufacturerMaker(item)} card /></div>
        )}
        {!full && item.quoteOnly && <p>Quotation only</p>}
        {!full && item.specifications && (
          <small className="catalogue-card-spec">
            {Object.values(item.specifications).join(" · ")}
          </small>
        )}
        {retail && !full && !item.quoteOnly && (
          <CardShoppingActions item={item} url={url} quickView={quickView} />
        )}
      </div>
      {retail && (
        <button
          className="save card-control"
          aria-label={
            saved
              ? `Remove ${item.name} from wishlist`
              : `Add ${item.name} to wishlist`
          }
          aria-pressed={saved}
          onClick={() => toggleLike(item.id)}
        >
          <Heart
            size={18}
            aria-hidden="true"
            fill={saved ? "currentColor" : "none"}
          />
        </button>
      )}
    </article>
  );
}

function CardShoppingActions({
  item,
  url,
  quickView,
}: {
  item: Listing;
  url: string;
  quickView: boolean;
}) {
  const {t}=useLocale();
  const cart = useDemo((state) => state.cart);
  const variants = retailVariants(item);
  const available = variants.filter(
    (variant) => availableCartUnits(variant, cart) > 0,
  );
  const [message, setMessage] = useState("");
  const add = (variant: RetailVariant) => {
    const success = addOne(item, variant);
    setMessage(
      success
        ? `Added ${item.name} (${variant.label}) to your demo cart.`
        : "No more units of this variant can be added.",
    );
    return success;
  };
  return (
    <div className="card-shopping-footer">
      <p className="card-feedback" role="status">
        {message}
      </p>
      <div className="card-shopping">
        {variants.filter((variant) => variant.stock > 0).length > 1 ? (
          <ShoppingDialog
            item={item}
            url={url}
            variants={variants}
            available={available}
            mode="cart"
            onAdd={add}
          />
        ) : (
          <button
            className="button card-control"
            disabled={!available.length}
            onClick={(event) => {
              if (event.detail <= 1 && available[0]) add(available[0]);
            }}
          >
            {t("Add to Cart")}
          </button>
        )}
        {quickView && (
          <ShoppingDialog
            item={item}
            url={url}
            variants={variants}
            available={available}
            mode="preview"
            onAdd={add}
          />
        )}
      </div>
    </div>
  );
}

function ShoppingDialog({
  item,
  url,
  variants,
  available,
  mode,
  onAdd,
  initialVariant,
  onSelect,
  exactSelection = false,
}: {
  item: Listing;
  url: string;
  variants: RetailVariant[];
  available: RetailVariant[];
  mode: "cart" | "preview";
  onAdd: (variant: RetailVariant) => boolean;
  initialVariant?: string;
  onSelect?: (id: string) => void;
  exactSelection?: boolean;
}) {
  const {t}=useLocale();
  const cart = useDemo((state) => state.cart);
  const saved = useDemo((state) => state.liked.includes(item.id));
  const toggleLike = useDemo((state) => state.toggleLike);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string>("");
  const [message, setMessage] = useState("");
  const preview = mode === "preview";
  const variant =
    variants.find((entry) => entry.id === selected) ??
    (exactSelection ? undefined : available[0] ?? variants[0]);
  const units = variant ? availableCartUnits(variant, cart) : 0;
  const photo = variant?.photos[0] ?? item.image;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setSelected(initialVariant ?? (exactSelection ? "" : available[0]?.id ?? variants[0]?.id ?? ""));
          setMessage("");
        }
      }}
    >
      <Dialog.Trigger
        className={preview ? "outline card-control" : "button card-control"}
        aria-label={preview ? `Quick view ${item.name}` : undefined}
        disabled={!preview && !available.length}
      >
        {t(preview ? "Quick view" : "Add to Cart")}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog detail-actions shopping-dialog">
          <div className="shopping-product">
            {photo && (
              <img
                className="shopping-product-image"
                src={asset(`images/${photo}.webp`)}
                alt={item.name}
              />
            )}
            <div className="shopping-product-copy">
              <Dialog.Title>
                {preview ? item.name : `Choose a variant for ${item.name}`}
              </Dialog.Title>
              <Dialog.Description>
                {item.detail} · {item.category}
              </Dialog.Description>
              {variant && <><p>
                {money(variant.price)} ·{" "}
                {variant.stock
                  ? `${variant.stock} in demo stock`
                  : "Out of demo stock"}
              </p>
              <p className="muted">SKU {variant.sku}</p></>}
            </div>
          </div>
          <label>
            Variant
            <select
              value={variant?.id ?? ""}
              onChange={(event) => {
                setSelected(event.target.value);
                onSelect?.(event.target.value);
                setMessage("");
              }}
            >
              {!variant && <option value="" disabled>Choose a variant</option>}
              {variants.map((entry) => (
                <option
                  key={entry.id}
                  value={entry.id}
                  disabled={mode === "cart" && !availableCartUnits(entry, cart)}
                >
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          {!!variant?.stock && <p>{units} more can be added</p>}
          <div className="actions">
            <button
              className="button"
              disabled={!units}
              onClick={(event) => {
                if (event.detail > 1 || !open || !variant || !onAdd(variant)) return;
                if (preview) setMessage("Added to your demo cart.");
                else setOpen(false);
              }}
            >
              {t("Add to Cart")}
            </button>
            {preview && (
              <button
                className="outline"
                aria-pressed={saved}
                onClick={() => toggleLike(item.id)}
              >
                Wishlist
              </button>
            )}
          </div>
          {preview && (
            <>
              <p role="status">{message}</p>
              <Link to={exactSelection ? listingVariantHref(item, variant) : url}>Open full product details</Link>
            </>
          )}
          <Dialog.Close className="outline">
            {preview ? "Close quick view" : "Cancel"}
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
