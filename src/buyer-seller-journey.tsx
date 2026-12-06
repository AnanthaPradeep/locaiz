import { useLocale } from "./i18n";
import { sourcingDraftSchema, sourcingSpecifications, type SourcingDraft } from "./sourcing-assistant";
import { ReviewPurchase } from "./market-reviews";
import { SupplierQuoteTable } from "./supplier-quote-table";
import { evaluateQuote } from "./quote-evaluation";
import { formatMinor } from "./sourcing/catalog";
import { reviewBuyingOffer } from "./saved-offers-api";
import { reviewOfferDelivery } from "./offer-delivery-api";
import { DeliveryBreakdown } from "./delivery-comparison";
import { destinationFromParams,destinationLabel,type DeliveryMode,type DomesticDestination } from "./landed-cost";
import { buyingQuantity,offerAmount } from "./offer-comparison";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { MarketGate, useMarketMutation } from "./market-account";
import { marketClient, validateUpload, verifyFileHeader } from "./market-foundation";
import { deleteRfqDraft, readRfqDrafts, saveRfqDraft } from "./rfq-drafts";
import { findRegionalCraft } from "./regional-crafts";
import { CraftBriefFields } from "./craft-brief-fields";
import { craftBriefLines, fieldsForCraft, requestedSample, sampleQuoteTerms, splitSampleQuote } from "./craft-brief";
import { SampleDetails, SampleHandoff, type JourneySample } from "./sample-handoff";
import { ProductionTracker, type ProductionUpdate } from "./production-tracker";
import { OrderDelivery, type OrderHandoff } from "./order-delivery";
import { OrderDetailHeader, OrderFulfilmentSummary, OrderNextAction } from "./order-detail";
import { BatchDelivery, batchProgress, batchStatus, useDeliveryBatches } from "./batch-delivery";
import { orderActions } from "./order-attention";
import { QuoteCapacity } from "./seller-workload";
import { QuoteCapacityReview } from "./quote-capacity-review";
import { deliveryPlanHref } from "./delivery-forecast";
import { effectiveAllocations, openChangeStatuses } from "./order-change-model";
import { OrderChangePanel, ProductionAllocations, useOrderChanges } from "./order-change-panel";
import { Page } from "./page";
import { ShortageResolution, type Replacement } from "./shortage-resolution";
import { readReorderSource, reorderHref, reorderSpecifications } from "./reorder-source";
import { readSavedDesign, savedDesignsHref } from "./saved-designs";
import { SaveDesignForm } from "./saved-design-library";
import { journeyAction as action } from "./journey-action";
import { projectHref } from "./sourcing-projects";
import { ConversationBrief, useBriefRevisions, useBriefUpdates } from "./project-brief-panel";

type Side = "buyer" | "seller";
type Terms = Record<
  string,
  string | number | boolean | null | { quantity: number; minor: number }[]
>;

async function validateAttachment(file: File) {
  await verifyFileHeader(file, validateUpload(file, true));
}
async function uploadAttachment(path: string, file: File) {
  const { error } = await marketClient!.storage
    .from("journey-private")
    .upload(path, file);
  if (error) {
    const existing = await marketClient!.storage
      .from("journey-private")
      .createSignedUrl(path, 10);
    if (existing.error) throw error;
  }
}
function Requirement({
  user,
  supplier,
  product,
  variant,
  offer,
  requestedQuantity,
  offerDestination,
  deliveryDestination,
  deliveryMode,
  offerNotes,
  assignment,
  startOpen,
  draft,
  draftId,
  regionalCraft,
  makerBrief,
  sourceOrder,
  designId,
  submitted,
}: {
  user: string;
  supplier: string | null;
  product: string | null;
  variant: string | null;
  offer: string | null;
  requestedQuantity: number | null;
  offerDestination: string;
  deliveryDestination: DomesticDestination|null;
  deliveryMode: DeliveryMode;
  offerNotes: string;
  assignment: string | null;
  startOpen: boolean;
  draft?: SourcingDraft;
  draftId: string | null;
  regionalCraft?: ReturnType<typeof findRegionalCraft>;
  makerBrief?: string;
  sourceOrder: string | null;
  designId: string | null;
  submitted: (id: string) => void;
}) {
  const {t}=useLocale();
  const mutation = useMarketMutation();
  const [saved] = useState(() => readRfqDrafts(user).find(({ id }) => id === draftId));
  const [submission, setSubmission] = useState(() => saved?.id ?? crypto.randomUUID());
  const [draftStatus, setDraftStatus] = useState("");
  const [review, setReview] = useState<{ title: string; lines: string[] }>();
  const [reviewError, setReviewError] = useState("");
  const context = saved ?? { product, variant, assignment };
  const offerId=saved?.offer ?? offer;
  const [offerQuantity,setOfferQuantity]=useState(()=>saved?.fields.quantity ?? String(requestedQuantity ?? ""));
  const enquiryQuantity=buyingQuantity(offerQuantity);
  const offerSupplier=saved?.offerSupplier ?? supplier;
  const validOffer=Boolean(offerId && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(offerId)
    && context.product && context.variant && offerSupplier);
  const offerQuery=useQuery({
    queryKey:["market","enquiry-offer",offerId,offerSupplier,context.product,context.variant],
    enabled:validOffer,
    refetchOnMount:"always",
    refetchOnWindowFocus:false,
    queryFn:async()=>{
      const result=await reviewBuyingOffer(offerId!);
      return result?.terms.accepting && result.terms.product===context.product &&
        result.terms.variant===context.variant && result.terms.supplier===offerSupplier ? result : null;
    },
  });
  const location=saved?.deliveryDestination ?? deliveryDestination;
  const mode=saved?.deliveryMode ?? deliveryMode;
  const enquiryNotes=offerNotes || (mode==="pickup" ? "Please confirm supplier collection terms." : location ?
    "Please confirm delivery charges, applicable taxes and delivery terms for "+destinationLabel(location)+"." : "");
  const deliveryReview=useQuery({
    queryKey:["market","enquiry-delivery",offerId,location,enquiryQuantity],
    enabled:validOffer && !!location && enquiryQuantity!==null,
    refetchOnMount:"always",refetchOnWindowFocus:false,
    queryFn:()=>reviewOfferDelivery(offerId!,location!,enquiryQuantity!),
  });
  const selectedOffer=deliveryReview.data?.terms ?? offerQuery.data?.terms;
  const reviewPending=!!location && !!offerId && (deliveryReview.isFetching || !deliveryReview.data || deliveryReview.isError);
  const currentAmount=selectedOffer ? offerAmount(selectedOffer,enquiryQuantity) : undefined;
  const values = saved?.fields;
  const selectedDesignId = saved?.designId ?? designId;
  const validDesign = Boolean(selectedDesignId && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(selectedDesignId));
  const design = useQuery({
    queryKey: ["market", "saved-design", user, selectedDesignId],
    enabled: validDesign,
    queryFn: () => readSavedDesign(selectedDesignId!, user),
  });
  const reorderId = design.data?.source_order_id ?? saved?.sourceOrder ?? sourceOrder;
  const validReorder = Boolean(reorderId && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reorderId));
  const reorder = useQuery({
    queryKey: ["market", "reorder-source", user, reorderId],
    enabled: validReorder,
    queryFn: () => readReorderSource(reorderId!, user),
  });
  const original = reorder.data?.terms.requirement;
  const originalSpecifications = design.data?.specifications ?? reorderSpecifications(reorder.data);
  const preferredSupplier = reorder.data?.business_id ?? supplier;
  const craft = values?.regionalCraft ?? regionalCraft?.craft;
  const hasCraftBrief = !reorderId && Boolean(fieldsForCraft(craft));
  function save(form: HTMLFormElement) {
    try {
      saveRfqDraft(user, {
        id: submission, edited: 0, fields: {}, suppliers: [], attachment: saved?.attachment ?? false,
        product: context.product, variant: context.variant, assignment: context.assignment,
        sourceOrder: reorderId ?? undefined,
        designId: selectedDesignId ?? undefined,
        offer: offerId ?? undefined,
        offerSupplier: offerId ? offerSupplier ?? undefined : undefined,
        deliveryDestination: location ?? undefined,
        deliveryMode: offerId ? mode : undefined,
      }, new FormData(form));
      setDraftStatus("Draft saved on this browser.");
    } catch {
      setDraftStatus("Draft could not be saved on this browser.");
    }
  }
  const suppliers = useQuery({
    queryKey: ["market", "journey-suppliers"],
    queryFn: async () => {
      const { data, error } = await marketClient!
        .from("sourcing_businesses")
        .select("id,name")
        .eq("published", true)
        .eq("trust_state", "verified")
        .order("name");
      if (error) throw error;
      return data;
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reviewPending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    let specifications = String(fields.get("specifications") ?? "");
    if (reorderId || (craft && hasCraftBrief)) {
      try {
        const brief = craft && hasCraftBrief ? craftBriefLines(craft, fields) : [];
        const notes = specifications.trim();
        specifications = [...brief, ...(notes ? [...(brief.length ? [""] : []), notes] : [])].join("\n");
        if (specifications.length > 3000) throw new Error("Shorten the specifications to fit the craft brief.");
        if (!review) {
          const selected = fields.getAll("supplier");
          if (!selected.length || selected.length > 5) throw new Error("Choose one to five suppliers.");
          const names = suppliers.data?.filter(({ id }) => selected.includes(id)).map(({ name }) => name);
          setReview({
            title: String(fields.get("title")),
            lines: [
              "Makers: " + (names?.join(", ") ?? ""),
              "Planned bulk quantity: " + fields.get("quantity") + " " + fields.get("unit"),
              "Delivery: " + fields.get("destination"),
              ...(fields.get("deadline") ? ["Required by: " + fields.get("deadline")] : []),
              ...(reorderId ? [notes === originalSpecifications ? "Specifications unchanged" : "Specifications updated"] : []),
              ...brief,
              ...(notes ? ["Notes: " + notes] : []),
            ],
          });
          setReviewError("");
          return;
        }
      } catch (error) {
        setReviewError((error as Error).message);
        return;
      }
    }
    const attachment = fields.get("attachment");
    fields.delete("attachment");
    const file =
      attachment instanceof File && attachment.size > 0
        ? attachment
        : undefined;
    void mutation.run(async () => {
      if (file) await validateAttachment(file);
      const payload = {
        ...Object.fromEntries(fields),
        specifications,
        submission,
        product: context.product,
        variant: context.variant,
        stockAssignment: context.assignment,
        budget: fields.get("budget") || null,
        businesses: fields.getAll("supplier"),
        custom: fields.has("custom"),
      };
      let id: string;
      if (reorderId) {
        const { data, error } = await marketClient!.rpc("journey_submit_reorder", {
          payload: { ...payload, sourceOrder: reorderId },
        });
        if (error) throw error;
        id = data as string;
      } else if (offerId) {
        const {data,error}=await marketClient!.rpc("journey_submit_offer",{
          payload:{...payload,offer:offerId,offerSupplier,offerVersion:deliveryReview.data?.version ?? offerQuery.data?.version,
            deliveryMode:mode,...(location ? {deliveryDestination:location,deliveryVersion:deliveryReview.data?.deliveryVersion} : {})},
        });
        if(error){
          if(error.message.includes("Current offer terms changed")) {
            await offerQuery.refetch();
            if(location) await deliveryReview.refetch();
          }
          throw error;
        }
        id=data as string;
      } else {
        id = await action("submit_rfq", payload);
      }
      if (file) {
        const { data, error } = await marketClient!
          .from("journey_threads")
          .select("id")
          .eq("rfq_id", id);
        if (error)
          throw new Error(
            "RFQ sent. Attachment could not be sent. Try again with the same form.",
          );
        try {
          await Promise.all(
            data.map(async (thread) => {
              const path =
                thread.id +
                "/" +
                user +
                "/" +
                submission +
                "." +
                file.type.split("/")[1];
              await uploadAttachment(path, file);
              await action("message", {
                id: thread.id,
                body: "Requirement attachment",
                attachment: path,
                requestKey: submission,
              });
            }),
          );
        } catch {
          throw new Error(
            "RFQ sent. Some attachments could not be sent. Retry the same form to finish sending.",
          );
        }
      }
      try {
        deleteRfqDraft(user, submission);
      } catch {
        setDraftStatus("Requirement sent. The local draft could not be removed.");
      }
      setSubmission(crypto.randomUUID());
      setReview(undefined);
      form.reset();
      submitted(id);
    }, "Requirement sent.");
  }
  if (selectedDesignId && !design.data) {
    return (
      <section className="journey-panel" aria-label="Saved design">
        {validDesign && design.isPending
          ? <p role="status">Loading saved design</p>
          : <p role="alert">This saved design is unavailable.</p>}
        {design.isError && <button className="outline" onClick={() => void design.refetch()}>Retry design</button>}
        <Link to={savedDesignsHref}>Back to Saved Designs</Link>
      </section>
    );
  }
  if (reorderId && !reorder.data) {
    return (
      <section className="journey-panel" aria-label="Reorder this design">
        {validReorder && reorder.isPending
          ? <p role="status">Loading completed order</p>
          : <p role="alert">This completed order is unavailable for reorder.</p>}
        {reorder.isError && <button className="outline" onClick={() => void reorder.refetch()}>Retry order</button>}
        <Link to="/account/buying-journey">Back to buying activity</Link>
      </section>
    );
  }
  if (offerId && (offerQuery.isError || !selectedOffer)) {
    return <section className="journey-panel" aria-label="Selected supplier offer">
      <p role={offerQuery.isFetching ? "status" : "alert"}>{offerQuery.isFetching ? "Checking current supplier offer" :
        offerQuery.isError ? "The current supplier offer could not be checked." : "This offer has changed or is unavailable."}</p>
      {validOffer && !offerQuery.isFetching && <button className="outline" onClick={()=>void offerQuery.refetch()}>Refresh offer</button>}
      {context.product && <Link to={"/listing/shop/"+encodeURIComponent(context.product)+"?"+
        new URLSearchParams({sku:context.variant ?? ""})}>Return to product</Link>}
    </section>;
  }
  return (
    <details
      className="journey-panel"
      open={supplier || startOpen || draftId || reorderId ? true : undefined}
    >
      <summary>{design.data ? "Request a quote for " + design.data.name : reorderId ? "Reorder this design" : "Send a request for quotation"}</summary>
      {selectedOffer && <section className="record journey-stack" aria-label="Selected supplier offer">
        <h3>{selectedOffer.name}</h3>
        <p>{selectedOffer.method} · SKU {selectedOffer.variant} · Minimum order {selectedOffer.moq} units</p>
        {enquiryQuantity!==null && enquiryQuantity<selectedOffer.moq &&
          <p>MOQ not met. Ask whether the supplier can accept {enquiryQuantity} units.</p>}
        {enquiryQuantity!==null && selectedOffer.maximum!=null && enquiryQuantity>selectedOffer.maximum &&
          <p>Above the published maximum. Ask whether the supplier can accept {enquiryQuantity} units.</p>}
        <p>{currentAmount?.tier ? formatMinor(currentAmount.tier.minor,selectedOffer.currency)+" per unit at this quantity" : "Applied price unavailable"}
          {" · "}{selectedOffer.leadDays==null ? "Lead time unconfirmed" : selectedOffer.leadDays+" days production lead time"}</p>
        <p>{selectedOffer.pickupId ? "Pickup offered" : "Pickup not confirmed"}
          {selectedOffer.shipping.length ? " · Ships to "+selectedOffer.shipping.join(", ") : ""}{!location && " · Shipping quote pending"}</p>
        <DeliveryBreakdown offer={selectedOffer} quantity={enquiryQuantity} destination={location} mode={mode}
          terms={deliveryReview.data?.delivery ?? null} loading={deliveryReview.isFetching} error={deliveryReview.isError} />
        {!!location && (deliveryReview.isError || deliveryReview.isSuccess && !deliveryReview.data) &&
          <button type="button" className="outline" onClick={()=>void deliveryReview.refetch()}>Recheck delivery</button>}
        <p>Current offer checked. This enquiry requests terms for your quantity.</p>
      </section>}
      {reorder.data && (
        <section className="record journey-stack" aria-label="Previous order">
          <Link to={"/account/journey?thread=" + reorder.data.thread_id}>Original order {reorder.data.id.slice(0, 8)}</Link>
          <p>Previous quantity: {original?.quantity ?? "Unrecorded"}. Request a current price, minimum quantity and lead time.</p>
          {reorder.data.terms.approvedSample && (
            <>
              <h3>Previously approved sample</h3>
              <SampleDetails sample={reorder.data.terms.approvedSample} />
            </>
          )}
          {suppliers.isSuccess && !suppliers.data.some(({ id }) => id === preferredSupplier) && (
            <p>The previous maker is unavailable for new RFQs. Choose another verified maker when ready to send.</p>
          )}
        </section>
      )}
      <form className="journey-form" onSubmit={submit} onChange={() => {
        if (review) setReview(undefined);
        if (reviewError) setReviewError("");
      }}>
        <label>
          {t("Requirement title")}
          <input name="title" defaultValue={values?.title ?? design.data?.name ?? original?.title ?? draft?.description ?? regionalCraft?.craft ?? makerBrief ?? selectedOffer?.productName} required minLength={3} maxLength={120} />
        </label>
        {craft && hasCraftBrief && <CraftBriefFields craft={craft} values={values} />}
        <label>
          {t("Specifications")}
          <textarea name="specifications" defaultValue={values?.specifications ?? (reorderId ? originalSpecifications : draft ? sourcingSpecifications(draft) : regionalCraft ? `Sourcing region: ${regionalCraft.state}` : offerId ? enquiryNotes : undefined)} maxLength={3000} />
        </label>
        <label>
          Private requirement attachment
          <input
            type="file"
            name="attachment"
            accept="application/pdf,image/png,image/jpeg,image/webp"
            required={saved?.attachment}
            aria-describedby="rfq-draft-attachment-note"
          />
        </label>
        <p id="rfq-draft-attachment-note">
          {saved?.attachment
            ? "Select your attachment again to send this draft."
            : "Drafts save form details. Select your attachment again when you resume."}
        </p>
        <div className="journey-fields">
          <label>
            {hasCraftBrief ? "Planned bulk quantity" : t("Quantity")}
            <input
              name="quantity"
              {...(offerId ? {value:offerQuantity,onChange:(event:React.ChangeEvent<HTMLInputElement>)=>setOfferQuantity(event.target.value)} :
                {defaultValue:values?.quantity ?? original?.quantity ?? draft?.quantity ?? requestedQuantity ?? undefined})}
              type="number"
              min={1}
              max={1000000}
              required
            />
          </label>
          <label>
            Unit
            <select name="unit" defaultValue={values?.unit ?? original?.unit ?? (draft?.unit || "units")}>
              <option>units</option>
              {!offerId && <><option>sets</option><option>pairs</option></>}
            </select>
          </label>
          <label>
            {t("Destination")}
            <input name="destination" defaultValue={location ? destinationLabel(location).slice(0,120) : values?.destination ?? original?.destination ?? draft?.destination ?? (offerId ? offerDestination : undefined)} readOnly={!!location} required minLength={2} maxLength={120} />
          </label>
          <label>
            Required by
            <input name="deadline" type="date" defaultValue={values?.deadline ?? draft?.deadline} />
          </label>
          <label>
            Currency code
            <input
              name="currency"
              defaultValue={values?.currency ?? reorder.data?.terms.quote?.currency ?? original?.currency ?? draft?.currency ?? selectedOffer?.currency ?? "INR"}
              required
              pattern="[A-Za-z]{3}"
            />
          </label>
          <label>
            Budget in minor units
            <input name="budget" type="number" min={0} defaultValue={values?.budget ?? (draft?.budget && draft.currency ? Math.round(draft.budget * 10 ** (new Intl.NumberFormat("en", {style:"currency",currency:draft.currency}).resolvedOptions().maximumFractionDigits ?? 2)) : undefined)} />
          </label>
        </div>
        <label>
          <input type="checkbox" name="custom" defaultChecked={saved ? values?.custom === "on" : Boolean(original?.custom ?? draft?.customisation)} /> Custom production required
        </label>
        {selectedOffer ? <input type="hidden" name="supplier" value={selectedOffer.supplier} /> : <fieldset>
          <legend>Invite up to five suppliers</legend>
          {suppliers.isPending && <p>Loading suppliers</p>}
          {suppliers.isError && <p role="alert">Unable to load suppliers.</p>}
          {suppliers.data?.length === 0 && (
            <p>No verified suppliers are accepting requests yet.</p>
          )}
          {suppliers.data
            ?.filter((item) => !context.assignment || (saved ? saved.suppliers.includes(item.id) : item.id === supplier))
            .map((item) => (
              <label className="journey-choice" key={item.id}>
                <input
                  type="checkbox"
                  name="supplier"
                  value={item.id}
                  defaultChecked={saved ? saved.suppliers.includes(item.id) : item.id === preferredSupplier}
                />{" "}
                {item.name}
              </label>
            ))}
        </fieldset>}
        {review && (
          <section className="record market-stack" aria-label={reorderId ? "Reorder RFQ review" : "Craft RFQ review"}>
            <h3>Review {review.title}</h3>
            <ul>{review.lines.map((line) => <li className="journey-message" key={line}>{line}</li>)}</ul>
          </section>
        )}
        {reviewError && <p role="alert">{reviewError}</p>}
        <div className="actions">
          <button className="outline" type="button" disabled={mutation.pending || suppliers.isPending} onClick={(event) => {
            if (event.currentTarget.form) save(event.currentTarget.form);
          }}>
            Save draft
          </button>
          <button className="button" disabled={mutation.pending || !suppliers.data?.length || reviewPending}>
            {(hasCraftBrief || reorderId) && !review ? "Review RFQ" : "Send RFQ"}
          </button>
        </div>
        {draftStatus && <p role="status">{draftStatus}</p>}
        {mutation.feedback}
      </form>
    </details>
  );
}

type Quote = {
  brief_revision_id: string;
  id: string;
  revision: number;
  currency: string;
  unit_minor: number;
  moq: number;
  tiers: { quantity: number; minor: number }[];
  shipping_minor: number | null;
  tax_minor: number | null;
  duties_minor: number | null;
  other_minor: number | null;
  production_days: number;
  proposed_ready_date?: string | null;
  transit_days: number | null;
  delivery_supported: boolean;
  method: "shipping" | "pickup";
  custom_terms: string;
  expires_at: string;
};
function QuoteEditor({
  id,
  editor,
  user,
  business,
  quantity,
  product,
  draft,
  current,
  currency,
  sampleQuantity,
  customRequested,
  briefRevision,
  managed,
  acknowledged,
}: {
  id: string;
  editor: RefObject<HTMLDetailsElement | null>;
  user: string;
  business: string;
  quantity: number;
  product: string | null;
  draft?: Terms;
  current?: Quote;
  currency: string;
  sampleQuantity?: string;
  customRequested: boolean;
  briefRevision?: string;
  managed: boolean;
  acknowledged: boolean;
}) {
  const mutation = useMarketMutation();
  const [baseBrief, setBaseBrief] = useState(() => typeof draft?.briefRevision === "string" ? draft.briefRevision : briefRevision);
  const staleBrief = !!briefRevision && !!baseBrief && baseBrief !== briefRevision;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const button = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement;
    void mutation.run(
      async () => {
        const tiers = String(fields.get("tierText"))
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => {
            const parts = line
              .trim()
              .split(":")
              .map((part) => part.trim());
            if (parts.length !== 2 || parts.some((part) => !/^\d+$/.test(part)))
              throw new Error(
                "Use quantity:price (minor units) for every tier.",
              );
            return { quantity: Number(parts[0]), minor: Number(parts[1]) };
          });
        const terms: Terms = {};
        for (const [key, value] of fields) terms[key] = String(value) || null;
        if (sampleQuantity && button.value === "submit_quote") {
          const notes = String(terms.customTerms ?? "").trim();
          const quoteTerms = sampleQuoteTerms(fields, notes);
          if (customRequested && !notes && quoteTerms)
            throw new Error("Include custom bulk terms separately from the sample quote.");
          terms.customTerms = quoteTerms;
        }
        terms.expires = terms.expires
          ? new Date(String(terms.expires)).toISOString()
          : null;
        await action(button.value, {
          ...terms,
          id,
          supported: fields.has("supported"),
          tiers,
          briefRevision: baseBrief ?? briefRevision,
        });
      },
      button.value === "save_quote" ? "Draft saved privately." : "Quote sent.",
    );
  }
  const value = (name: string, fallback?: string | number | null) =>
    String(draft && name in draft ? (draft[name] ?? "") : (fallback ?? ""));
  const sample = splitSampleQuote(current?.custom_terms);
  const expires = value("expires", current?.expires_at);
  const localExpiry = expires
    ? new Date(
        new Date(expires).getTime() -
          new Date(expires).getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16)
    : "";
  return (
    <details className="journey-panel" ref={editor}>
      <summary>{current ? "Revise quote" : "Prepare quote"}</summary>
      {staleBrief && <p role="status">The buyer published a new brief. Your quote inputs are preserved. Review the latest brief before submitting.</p>}
      {staleBrief && (!managed || acknowledged) && <button className="outline" type="button" onClick={() => setBaseBrief(briefRevision)}>Use Current Brief with These Inputs</button>}
      {managed && !acknowledged && <p>Acknowledge the current brief before submitting a quote.</p>}
      <form className="journey-form" onSubmit={submit}>
        <QuoteCapacity user={user} business={business} quantity={quantity} product={product} quote={current?.id}
          initialGroup={typeof draft?.capacityGroup === "string" ? draft.capacityGroup : undefined}
          initialDate={value("proposedReadyDate", current?.proposed_ready_date)} />
        <div className="journey-fields">
          <label>
            Currency code
            <input
              name="currency"
              required
              pattern="[A-Za-z]{3}"
              defaultValue={value("currency", current?.currency ?? currency)}
            />
          </label>
          {(
            [
              [
                "unitMinor",
                "Unit price (minor units)",
                current?.unit_minor,
                true,
              ],
              ["moq", "Minimum order quantity", current?.moq, true],
              [
                "shipping",
                "Shipping (minor units)",
                current?.shipping_minor,
                false,
              ],
              ["tax", "Tax (minor units)", current?.tax_minor, false],
              ["duties", "Duties (minor units)", current?.duties_minor, false],
              [
                "other",
                "Other fees (minor units)",
                current?.other_minor,
                false,
              ],
              ["production", "Production days", current?.production_days, true],
              ["transit", "Transit days", current?.transit_days, false],
            ] as const
          ).map(([name, label, fallback, required]) => (
            <label key={name}>
              {label}
              <input
                name={name}
                type="number"
                min={name === "moq" ? 1 : 0}
                required={required}
                defaultValue={value(name, fallback)}
              />
            </label>
          ))}
          <label>
            Fulfillment
            <select
              name="method"
              defaultValue={value("method", current?.method ?? "shipping")}
            >
              <option value="shipping">Shipping</option>
              <option value="pickup">Pickup</option>
            </select>
          </label>
          <label>
            Expires
            <input
              name="expires"
              type="datetime-local"
              required
              defaultValue={localExpiry}
            />
          </label>
        </div>
        <label>
          Price tiers (quantity:price per line in minor units)
          <textarea
            name="tierText"
            defaultValue={value(
              "tierText",
              current?.tiers
                .map((tier) => tier.quantity + ":" + tier.minor)
                .join("\n"),
            )}
          />
        </label>
        {sampleQuantity && (
          <fieldset className="journey-fields">
            <legend>Sample quote</legend>
            <p>Buyer requested {sampleQuantity} for sampling. These terms are separate from the bulk quote and order total.</p>
            <label>
              Sample cost (minor units)
              <input name="sampleCost" type="number" min={0} max={1000000000000} step={1} defaultValue={value("sampleCost", sample.cost)} />
            </label>
            <label>
              Sample lead time (days)
              <input name="sampleLead" type="number" min={0} max={3650} step={1} defaultValue={value("sampleLead", sample.lead)} />
            </label>
            <label>
              Sample delivery option
              <select name="sampleDelivery" defaultValue={value("sampleDelivery", sample.delivery)}>
                <option value="">Choose an option</option>
                <option>Shipping</option>
                <option>Pickup</option>
                <option>Shipping or pickup</option>
              </select>
            </label>
          </fieldset>
        )}
        <label>
          Custom terms
          <textarea
            name="customTerms"
            maxLength={2000}
            defaultValue={value("customTerms", sampleQuantity ? sample.notes : current?.custom_terms)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            name="supported"
            defaultChecked={Boolean(
              draft?.supported ?? current?.delivery_supported,
            )}
          />{" "}
          Can fulfill at the requested destination
        </label>
        <div className="journey-actions">
          <button
            className="button"
            value="save_quote"
            formNoValidate
            disabled={mutation.pending}
          >
            Save draft
          </button>
          <button
            className="button"
            value="submit_quote"
            disabled={mutation.pending || staleBrief || (managed && (!acknowledged || !briefRevision))}
          >
            {current ? "Send revision" : "Send quote"}
          </button>
        </div>
        {mutation.feedback}
      </form>
    </details>
  );
}

type Thread = {
  id: string;
  business_id: string;
  rfq_id: string;
  invite_state: string;
  quote_state: string;
  latest_quote: string | null;
  journey_rfqs: {
    brief_managed: boolean;
    title: string;
    specifications: string;
    source_order_id: string | null;
    custom: boolean;
    budget_minor: number | null;
    product_id: string | null;
    variant_id: string | null;
    quantity: number;
    unit: string;
    destination: string;
    delivery_preference?: DeliveryMode|null;
    deadline: string | null;
    currency: string;
    buyer_id: string;
  };
  sourcing_businesses: { name: string } | null;
};
type JourneyEvent = { id: number; thread_id: string; kind: string };
type Message = {
  id: number;
  side: Side;
  body: string;
  attachment: string | null;
  created_at: string;
};

const price = (amount: number | null, currency: string) =>
  amount === null
    ? "Pending"
    : formatMinor(amount, currency as Parameters<typeof formatMinor>[1]);

function QuoteCustomTerms({ quote }: { quote: Quote }) {
  const sample = splitSampleQuote(quote.custom_terms);
  return (
    <>
      {sample.cost && (
        <section className="record market-stack" aria-label="Sample quote">
          <h4>Sample quote</h4>
          <p>Sample cost {price(Number(sample.cost), quote.currency)} · Lead time {sample.lead} days · {sample.delivery}</p>
          <p>Separate from the bulk order total.</p>
        </section>
      )}
      {sample.notes && <p className="journey-message">{sample.notes}</p>}
    </>
  );
}

function ThreadDetail({
  thread,
  side,
  user,
  notifications,
}: {
  thread: Thread;
  side: Side;
  user: string;
  notifications: JourneyEvent[];
}) {
  const { id, journey_rfqs: requirement } = thread;
  const briefHistory = useBriefRevisions(thread.rfq_id, user);
  const brief = briefHistory.data?.[0];
  const briefUpdates = useBriefUpdates(user, brief?.id, id);
  const acknowledged = briefUpdates.data?.[0]?.acknowledged_at;
  const [projectParams] = useSearchParams();
  const project = side === "buyer" ? projectParams.get("project") : null;
  const step = project ? projectParams.get("step") : null;
  const focus = projectParams.get("focus");
  const navigationKey = useLocation().key;
  const focusedAction = useRef("");
  const quoteEditor = useRef<HTMLDetailsElement>(null);
  const [staleAction, setStaleAction] = useState("");
  const mutation = useMarketMutation();
  const originalOrder = useQuery({
    queryKey: ["market", "reorder-reference", user, requirement.source_order_id],
    enabled: Boolean(requirement.source_order_id),
    queryFn: () => readReorderSource(requirement.source_order_id!),
  });
  const [attachment, setAttachment] = useState<{
    key: string;
    path: string;
    file: File;
  }>();
  const [messageKey, setMessageKey] = useState(() => crypto.randomUUID());
  const [download, setDownload] = useState<{ path: string; url: string }>();
  const messages = useInfiniteQuery({
    queryKey: ["market", "journey-messages", user, id],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => {
      let query = marketClient!
        .from("journey_messages")
        .select("id,side,body,attachment,created_at")
        .eq("thread_id", id)
        .order("id", { ascending: false })
        .limit(25);
      if (pageParam !== null) query = query.lt("id", pageParam);
      const { data, error } = await query;
      if (error) throw error;
      return data as Message[];
    },
    getNextPageParam: (page) =>
      page.length === 25 ? page.at(-1)?.id : undefined,
    refetchInterval: 15000,
  });
  const details = useQuery({
    queryKey: ["market", "journey-thread", user, id],
    queryFn: async () => {
      const responses = await Promise.all([
        marketClient!
          .from("journey_quote_revisions")
          .select("*")
          .eq("thread_id", id)
          .order("revision", { ascending: false }),
        marketClient!
          .from("journey_quote_drafts")
          .select("terms")
          .eq("thread_id", id)
          .maybeSingle(),
        marketClient!
          .from("journey_orders")
          .select("id,status,terms,original_ready_date,journey_production_updates(id,revision,stage,completed_quantity,ready_date,previous_ready_date,date_reason,note,created_at),journey_order_handoffs(method,ordered_quantity,carrier,tracking_number,estimated_delivery,pickup_location,pickup_start,pickup_end,instructions,created_at,received_quantity,received_at,receipt_note,journey_order_replacements(id,quantity,method,expected_date,instructions,accepted_at,proposed_at,received_at,received_quantity))")
          .eq("thread_id", id)
          .order("revision", { referencedTable: "journey_production_updates", ascending: false })
          .maybeSingle(),
        marketClient!
          .from("journey_shortlists")
          .select("thread_id")
          .eq("thread_id", id)
          .maybeSingle(),
        marketClient!
          .from("journey_samples")
          .select("id,quote_revision,quantity,cost_minor,currency,lead_days,delivery,status,feedback")
          .eq("thread_id", id)
          .order("quote_revision", { ascending: false }),
      ]);
      for (const { error } of responses) if (error) throw error;
      const [quotes, draft, order, shortlist, samples] = responses;
      return {
        quotes: quotes.data as Quote[],
        draft: draft.data?.terms as Terms | undefined,
        order: order.data,
        shortlisted: Boolean(shortlist.data),
        samples: samples.data as JourneySample[],
      };
    },
    refetchInterval: 15000,
  });
  const latest = details.data?.quotes.find(
    (quote) => quote.id === thread.latest_quote,
  );
  const agreedUnit =
    latest?.tiers.reduce<{ quantity: number; minor: number } | undefined>(
      (best, tier) =>
        tier.quantity <= requirement.quantity &&
        (!best || tier.quantity > best.quantity)
          ? tier
          : best,
      undefined,
    )?.minor ?? latest?.unit_minor;
  const order = details.data?.order;
  const orderChanges = useOrderChanges(user, order?.id);
  const batchQuery = useDeliveryBatches(user, order?.id);
  const batches = batchQuery.data ?? [];
  const batchMode = batches.length > 0;
  const amendments = orderChanges.data?.amendments ?? [];
  const handoff = order?.journey_order_handoffs as
    (OrderHandoff & { journey_order_replacements: Replacement[] }) | null | undefined;
  const replacements = [...(handoff?.journey_order_replacements ?? [])]
    .sort((a, b) => a.proposed_at.localeCompare(b.proposed_at));
  const production = (order?.journey_production_updates ?? []) as ProductionUpdate[];
  const originalQuantity = Number(order?.terms.requirement?.quantity);
  const trackedQuantity = amendments[0]?.effective_quantity ?? originalQuantity;
  const legacyReceived = (handoff?.received_quantity ?? 0) + replacements.reduce((sum, item) => sum + (item.received_quantity ?? 0), 0);
  const batchSummary = batchMode ? batchProgress(batches, trackedQuantity, production[0]?.completed_quantity ?? 0) : undefined;
  let fulfilmentStatus = ({
    confirmed: "Confirmed", preparing: "Production in progress", dispatched: "Dispatched",
    ready: "Ready for pickup", completed: "Completed", cancelled: "Cancelled", disputed: "Disputed",
  } as Record<string, string>)[order?.status ?? ""] ?? "Order";
  if (batchSummary && order?.status === "preparing") {
    const statuses = batches.map((batch) => batchStatus(batch, order.terms.quote.method));
    if (batchSummary.openShortage) fulfilmentStatus = "Shortage open";
    else if (batchSummary.received) fulfilmentStatus = "Partially received";
    else if (statuses.includes("Ready for pickup")) fulfilmentStatus = "Ready for pickup";
    else if (batchSummary.handedOff) fulfilmentStatus = batchSummary.handedOff < trackedQuantity ? "Partially dispatched" : "Dispatched";
    else if (statuses.includes("Awaiting buyer approval")) fulfilmentStatus = "Awaiting buyer approval";
    else fulfilmentStatus = batchSummary.packed < trackedQuantity ? "Partially packed" : "Packed";
  }
  const originalSpecification = String(order?.terms.requirement?.specifications ?? requirement.specifications ?? "");
  const actionReady = details.isSuccess && batchQuery.isSuccess && orderChanges.isSuccess &&
    !details.isFetching && !batchQuery.isFetching && !orderChanges.isFetching;
  const focusKey = navigationKey + ":" + focus;
  useEffect(() => {
    if (!focus || !actionReady || !order || focusedAction.current === focusKey) return;
    const available = focus === "project-handoff-order" || orderActions({
      status: order.status, method: order.terms.quote.method, quantity: trackedQuantity,
      production: production[0], changeStatuses: orderChanges.data?.requests.filter((request) => request.initiator_side !== "seller").map(({ status }) => status) ?? [],
      scheduleStatus: orderChanges.data?.requests.find(({ initiator_side, status }) =>
        initiator_side === "seller" && openChangeStatuses.includes(status))?.status,
      hasAmendment: amendments.length > 0, batches, handoff, replacements,
    }, side).some((item) => item.target === focus);
    const panel = document.getElementById("project-handoff-order");
    const target = available ? document.getElementById(focus) : null;
    const destination = target && panel?.contains(target) ? target : panel;
    if (!destination) return;
    focusedAction.current = focusKey;
    if (destination instanceof HTMLDetailsElement) destination.open = true;
    destination.scrollIntoView({ block: "start" });
    destination.focus({ preventScroll: true });
    if (destination !== target) setStaleAction(focusKey);
  }, [focus, focusKey, actionReady, order, trackedQuantity, production, orderChanges.data, amendments, batches, handoff, replacements, side]);
  const actionable =
    latest && brief && latest.brief_revision_id === brief.id && new Date(latest.expires_at).getTime() > Date.now() && !order;
  const sample = details.data?.samples[0];
  const sampleQuantity = requestedSample(brief?.brief.specifications ?? requirement.specifications);
  const approvedProjectSample = !project || !sampleQuantity || details.data?.samples.some((item) => item.quote_revision === latest?.revision && item.status === "approved");
  useEffect(() => {
    if (!step || !details.data) return;
    const element = document.getElementById("project-handoff-" + step);
    if (element) {
      if (element instanceof HTMLDetailsElement) element.open = true;
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: "start" });
    }
  }, [step, details.isSuccess, id, details.data]);
  const sampleTerms = splitSampleQuote(latest?.custom_terms);
  const sampleOffer = actionable && latest && sampleQuantity && sampleTerms.cost &&
      thread.invite_state === "accepted" && !["withdrawn", "declined"].includes(thread.quote_state)
    ? { ...sampleTerms, id: latest.id, revision: latest.revision, currency: latest.currency, quantity: sampleQuantity }
    : undefined;
  function run(
    command: string,
    payload: Record<string, unknown> = {},
    feedback?: string,
  ) {
    void mutation.run(() => action(command, { id, ...payload }), feedback);
  }
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = fields.get("file");
    const command =
      (event.nativeEvent as SubmitEvent).submitter instanceof
        HTMLButtonElement &&
      ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)
        .value === "clarify"
        ? "clarify"
        : "message";
    const body = String(fields.get("body") ?? "").trim();
    void mutation.run(async () => {
      let path: string | undefined;
      if (file instanceof File && file.size > 0) {
        await validateAttachment(file);
        if (
          attachment?.file.name === file.name &&
          attachment.file.size === file.size &&
          attachment.file.lastModified === file.lastModified
        ) {
          path = attachment.path;
        } else {
          path =
            id + "/" + user + "/" + messageKey + "." + file.type.split("/")[1];
          const { error } = await marketClient!.storage
            .from("journey-private")
            .upload(path, file);
          if (error) throw error;
          setAttachment({ path, key: messageKey, file });
        }
      }
      await action(command, {
        id,
        body,
        attachment: path ?? null,
        requestKey:
          attachment?.path === path && attachment ? attachment.key : messageKey,
      });
      setMessageKey(crypto.randomUUID());
      setAttachment(undefined);
      form.reset();
    }, "Message sent.");
  }
  const quoteButton = (command: string, label: string) => (
    <button
      className="button"
      disabled={mutation.pending}
      onClick={() => run(command, { quote: latest?.id })}
    >
      {label}
    </button>
  );
  const nextOrder = side === "seller" && order
    ? order.status === "confirmed" ? "preparing"
      : !handoff && ["ready", "dispatched"].includes(order.status) ? "completed"
      : undefined
    : undefined;
  return (
    <section className="journey-panel">
      <h2>{requirement.title}</h2>
      <p>
        {thread.sourcing_businesses?.name} · {requirement.quantity}{" "}
        {requirement.unit} · {requirement.destination}
      </p>
      {requirement.delivery_preference && <p>{requirement.delivery_preference==="pickup" ? "Collection requested" : "Delivery requested"}</p>}
      {requirement.product_id && (
        <p>
          <Link to={"/listing/shop/" + requirement.product_id}>
            View requested product
          </Link>
          {requirement.variant_id && " · " + requirement.variant_id}
        </p>
      )}
      {requirement.budget_minor !== null && (
        <p>
          Budget {price(requirement.budget_minor, requirement.currency)} ·{" "}
          {requirement.currency}
        </p>
      )}
      {requirement.custom && <p>Custom production requested</p>}
      {requirement.deadline && <p>Required by {requirement.deadline}</p>}
      {requirement.source_order_id && (
        <section className="record journey-stack" aria-label="Reorder reference">
          <h3>Reorder from saved specifications</h3>
          {originalOrder.data && (
            <>
              <Link to={(side === "buyer" ? "/account/journey" : "/business/journey") + "?thread=" + originalOrder.data.thread_id}>
                Original order {originalOrder.data.id.slice(0, 8)}
              </Link>
              {originalOrder.data.terms.approvedSample && (
                <>
                  <h4>Previously approved sample</h4>
                  <SampleDetails sample={originalOrder.data.terms.approvedSample} />
                </>
              )}
            </>
          )}
        </section>
      )}
      {requirement.specifications && (
        <p className="journey-message">{requirement.specifications}</p>
      )}
      <p>
        Invitation {thread.invite_state} · Quote{" "}
        {thread.quote_state.replaceAll("_", " ")}
      </p>
      {notifications.length > 0 && (
        <button
          className="button"
          disabled={mutation.pending}
          onClick={() =>
            run("read", {
              through: Math.max(...notifications.map((event) => event.id)),
            })
          }
        >
          Mark updates as read
        </button>
      )}
      {side === "seller" && thread.invite_state === "invited" && (
        <div className="journey-actions">
          <button
            className="button"
            disabled={mutation.pending}
            onClick={() => run("invite_reply", { state: "accepted" })}
          >
            Accept invitation
          </button>
          <button
            className="button"
            disabled={mutation.pending}
            onClick={() => run("invite_reply", { state: "declined" })}
          >
            Decline invitation
          </button>
        </div>
      )}
      {details.isPending && <p role="status">Loading conversation</p>}
      {details.isError && (
        <p role="alert">
          Unable to load conversation.{" "}
          <button className="button" onClick={() => void details.refetch()}>
            Retry
          </button>
        </p>
      )}
      {details.data && (
        <>
          <h3>Messages</h3>
          {messages.isPending && <p role="status">Loading messages</p>}
          {messages.isError && (
            <p role="alert">
              Unable to load messages.{" "}
              <button
                className="button"
                onClick={() => void messages.refetch()}
              >
                Retry messages
              </button>
            </p>
          )}
          {messages.hasNextPage && (
            <button
              className="button"
              disabled={messages.isFetching}
              onClick={() => void messages.fetchNextPage()}
            >
              Load earlier messages
            </button>
          )}
          <ol className="journey-messages">
            {(messages.data?.pages.flat() ?? []).reverse().map((message) => (
              <li key={message.id}>
                <strong>
                  {message.side === side ? "Your side" : message.side}
                </strong>
                {" · "}
                <time dateTime={message.created_at}>
                  {new Date(message.created_at).toLocaleString()}
                </time>
                <p className="journey-message">{message.body}</p>
                {message.attachment &&
                  (download?.path === message.attachment ? (
                    <a
                      href={download.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open attachment
                    </a>
                  ) : (
                    <button
                      className="button"
                      disabled={mutation.pending}
                      onClick={() =>
                        void mutation.run(async () => {
                          const { data, error } = await marketClient!.storage
                            .from("journey-private")
                            .createSignedUrl(message.attachment!, 60, {
                              download: true,
                            });
                          if (error) throw error;
                          setDownload({
                            path: message.attachment!,
                            url: data.signedUrl,
                          });
                        }, "Attachment link available for one minute.")
                      }
                    >
                      Get private attachment
                    </button>
                  ))}
              </li>
            ))}
          </ol>
          <form className="journey-form" onSubmit={send}>
            <label>
              Message
              <textarea id="journey-message-body" name="body" maxLength={3000} />
            </label>
            <label>
              Private attachment
              <input
                name="file"
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
              />
            </label>
            <div className="journey-actions">
              <button className="button" disabled={mutation.pending}>
                Send message
              </button>
              {!order && (side === "seller" || actionable) && (
                <button
                  className="button"
                  value="clarify"
                  disabled={mutation.pending}
                >
                  Ask for clarification
                </button>
              )}
            </div>
          </form>
          <ConversationBrief revisions={briefHistory.data ?? []} thread={id}
            seller={side === "seller" && thread.invite_state !== "declined"} managed={requirement.brief_managed} acknowledged={acknowledged} />
          {side === "seller" &&
            thread.invite_state === "accepted" &&
            !order && (
              brief && <QuoteEditor
                key={latest?.id ?? id}
                id={id}
                editor={quoteEditor}
                user={user}
                business={thread.business_id}
                quantity={requirement.quantity}
                product={requirement.product_id}
                draft={details.data.draft}
                current={latest}
                currency={requirement.currency}
                sampleQuantity={sampleQuantity}
                customRequested={requirement.custom}
                managed={requirement.brief_managed}
                acknowledged={!!acknowledged}
                briefRevision={brief?.id}
              />
            )}
          {project && <Link to={projectHref(project)}>Return to Project</Link>}
          <div id="project-handoff-sample" tabIndex={-1}>
            <SampleHandoff thread={id} side={side} samples={details.data.samples} offer={sampleOffer} />
          </div>
          {latest && (
            <div className="journey-panel">
              <h3>Quote revisions</h3>
              {details.data.quotes.map((quote) => (
                <details
                  key={quote.id}
                  open={quote.id === latest.id ? true : undefined}
                >
                  <summary>
                    Revision {quote.revision} ·{" "}
                    {price(quote.unit_minor, quote.currency)} per unit ·{" "}
                    {new Date(quote.expires_at).getTime() <= Date.now()
                      ? "Expired"
                      : "Valid until " +
                        new Date(quote.expires_at).toLocaleString()}
                  </summary>
                  {briefHistory.data?.find(({ id }) => id === quote.brief_revision_id) && <p>
                    Based on brief v{briefHistory.data.find(({ id }) => id === quote.brief_revision_id)!.version}
                    {brief && brief.id !== quote.brief_revision_id && " · Updated quote needed"}
                  </p>}
                  <p>
                    Minimum {quote.moq} · {quote.production_days} production
                    days · {quote.transit_days ?? "Pending"} transit days ·{" "}
                    {quote.method}
                  </p>
                  {quote.proposed_ready_date && <p>Proposed ready date: <time dateTime={quote.proposed_ready_date}>{quote.proposed_ready_date}</time></p>}
                  <p>
                    Shipping {price(quote.shipping_minor, quote.currency)} · Tax{" "}
                    {price(quote.tax_minor, quote.currency)} · Duties{" "}
                    {price(quote.duties_minor, quote.currency)} · Other fees{" "}
                    {price(quote.other_minor, quote.currency)}
                  </p>
                  <p>
                    {quote.delivery_supported
                      ? "Destination supported"
                      : "Destination unavailable"}
                  </p>
                  {quote.tiers.map((tier) => (
                    <p key={tier.quantity}>
                      From {tier.quantity} · {price(tier.minor, quote.currency)}{" "}
                      per unit
                    </p>
                  ))}
                  {quote.custom_terms && (
                    <QuoteCustomTerms quote={quote} />
                  )}
                </details>
              ))}
              <div className="journey-actions">
                {side === "buyer" && (
                  <button
                    className="button"
                    disabled={mutation.pending}
                    onClick={() =>
                      run("shortlist", {
                        state: details.data?.shortlisted ? "remove" : "add",
                      })
                    }
                  >
                    {details.data.shortlisted
                      ? "Remove from shortlist"
                      : "Shortlist quote"}
                  </button>
                )}
                {side === "buyer" &&
                  actionable &&
                  ["submitted", "revised", "under_discussion"].includes(
                    thread.quote_state,
                  ) &&
                  quoteButton("select_quote", "Select quote")}
                {side === "buyer" &&
                  actionable &&
                  [
                    "submitted",
                    "revised",
                    "under_discussion",
                    "selected",
                  ].includes(thread.quote_state) &&
                  quoteButton("decline_quote", "Decline quote")}
                {side === "seller" &&
                  actionable &&
                  thread.quote_state === "selected" &&
                  <QuoteCapacityReview key={latest.id} user={user} thread={id} quote={latest.id}
                    seller={thread.sourcing_businesses?.name}
                    commercialTerms={{price: price(agreedUnit ?? latest.unit_minor, latest.currency) + " " + latest.currency,
                      moq: latest.moq, productionDays: latest.production_days, method: latest.method,
                      transitDays: latest.transit_days, expiresAt: latest.expires_at, briefVersion: brief?.version}}
                    onRevise={() => {
                      if (!quoteEditor.current) return;
                      quoteEditor.current.open = true;
                      quoteEditor.current.querySelector("summary")?.focus();
                    }} />}
                {side === "seller" &&
                  !order &&
                  !["withdrawn", "declined"].includes(thread.quote_state) &&
                  quoteButton("withdraw_quote", "Withdraw quote")}
              </div>
              {side === "buyer" &&
                actionable &&
                thread.quote_state === "confirmed" && ((sample && sample.status !== "approved") || !approvedProjectSample) && (
                  <p>Approve the current sample before creating the bulk order.</p>
                )}
              {side === "buyer" &&
                actionable &&
                thread.quote_state === "confirmed" && (!sample || sample.status === "approved") && approvedProjectSample && (
                  <details id="project-handoff-order" tabIndex={-1}>
                    <summary>Review and create order</summary>
                    <p>
                      Creates an order for {requirement.quantity}{" "}
                      {requirement.unit} using revision {latest.revision}.
                      Payment is handled separately.
                    </p>
                    {sample && (
                      <section aria-label="Approved sample">
                        <h4>Approved sample</h4>
                        <SampleDetails sample={sample} />
                      </section>
                    )}
                    {agreedUnit !== undefined && (
                      <p>
                        Agreed total{" "}
                        {price(
                          agreedUnit * requirement.quantity +
                            (latest.shipping_minor ?? 0) +
                            (latest.tax_minor ?? 0) +
                            (latest.duties_minor ?? 0) +
                            (latest.other_minor ?? 0),
                          latest.currency,
                        )}{" "}
                        · {latest.currency} · {latest.method} ·{" "}
                        {requirement.destination}
                      </p>
                    )}
                    {quoteButton("create_order", "Confirm and create order")}
                  </details>
                )}
            </div>
          )}
          {order && (
            <div className="journey-panel" id="project-handoff-order" tabIndex={-1}>
              {focus && staleAction === focusKey && <p role="status">This action is no longer pending. The order has been updated.</p>}
              <OrderDetailHeader reference={order.id.slice(0, 8)}
                title={order.terms.requirement?.title ?? requirement.title} side={side}
                method={order.terms.quote.method} commercial={price(order.terms.totalMinor, order.terms.quote.currency)}
                status={fulfilmentStatus} />
              {handoff && <OrderFulfilmentSummary ordered={handoff.ordered_quantity} received={legacyReceived}>
                {handoff.received_quantity !== null && legacyReceived < handoff.ordered_quantity &&
                  <p>{handoff.ordered_quantity - legacyReceived} units in open shortage</p>}
              </OrderFulfilmentSummary>}
              {handoff && side === "buyer" && handoff.received_quantity === null && ["dispatched", "ready"].includes(order.status) &&
                <OrderNextAction target="legacy-receipt" label="Confirm receipt" note="Enter the quantity received from this handoff." />}
              <div id="project-handoff-delivery" tabIndex={-1}>
                {!handoff && batchQuery.isPending && <p role="status">Loading delivery progress</p>}
                {batchQuery.isError && <button className="outline" onClick={() => void batchQuery.refetch()}>Retry batch delivery</button>}
                {!handoff && batchQuery.isSuccess && orderChanges.isSuccess && (batchMode || ["confirmed", "preparing"].includes(order.status)) && Number.isInteger(trackedQuantity) && trackedQuantity > 0 &&
                  (order.terms.quote.method === "shipping" || order.terms.quote.method === "pickup") && <BatchDelivery
                    key={order.id} batches={batches} thread={id} side={side} method={order.terms.quote.method}
                    editable={order.status === "preparing" && !orderChanges.data.requests.some(({ status, initiator_side }) =>
                      initiator_side !== "seller" && openChangeStatuses.includes(status))}
                    ordered={trackedQuantity} completed={production[0]?.completed_quantity ?? 0}
                    allocations={effectiveAllocations(originalQuantity, originalSpecification, order.original_ready_date, amendments)}
                    version={amendments[0]?.version ?? 0} />}
                {!batchMode && <OrderDelivery
                key={order.id}
                thread={id}
                side={side}
                method={order.terms.quote.method}
                status={order.status}
                handoff={handoff}
                canHandoff={side === "seller" && batchQuery.isSuccess && orderChanges.isSuccess && !handoff && order.status === "preparing" &&
                  Number.isInteger(trackedQuantity) && trackedQuantity > 0 &&
                  ((!production.length && !amendments.length) || production[0]?.stage === "packed")}
              />}</div>
              <ShortageResolution thread={id} side={side} status={order.status} handoff={handoff} replacements={replacements} />
              <div id="project-handoff-production" tabIndex={-1}><ProductionTracker
                thread={id}
                quantity={Number.isInteger(trackedQuantity) && trackedQuantity > 0 ? trackedQuantity : requirement.quantity}
                original={order.original_ready_date}
                updates={production}
                orderVersion={amendments[0]?.version ?? 0}
                quantityAt={(createdAt) => amendments.find(({ accepted_at }) => Date.parse(accepted_at) <= Date.parse(createdAt))?.effective_quantity ?? originalQuantity}
                allocations={amendments.length > 0 && <ProductionAllocations originalQuantity={originalQuantity}
                  specification={originalSpecification} readyDate={order.original_ready_date} completed={production[0]?.completed_quantity ?? 0} amendments={amendments} />}
                editable={side === "seller" && orderChanges.isSuccess && Number.isInteger(trackedQuantity) && trackedQuantity > 0 &&
                  ["confirmed", "preparing"].includes(order.status)}
              /></div>
              {orderChanges.isPending && <p role="status">Loading order changes</p>}
              {orderChanges.isError && <button className="outline" onClick={() => void orderChanges.refetch()}>Retry order changes</button>}
              {orderChanges.data && Number.isInteger(originalQuantity) && originalQuantity > 0 && <OrderChangePanel
                thread={id} side={side} status={order.status} quantity={trackedQuantity}
                originalQuantity={originalQuantity} originalSpecification={originalSpecification} originalReady={order.original_ready_date}
                currency={order.terms.quote.currency} originalMinor={order.terms.totalMinor}
                order={order.id} title={requirement.title} maker={thread.sourcing_businesses?.name} method={order.terms.quote.method}
                deadline={order.terms.requirement?.deadline ?? null} transitDays={order.terms.quote.transit_days ?? null}
                batches={batches} hasHandoff={!!handoff || !batchQuery.isSuccess}
                progress={production[0]} requests={orderChanges.data.requests} amendments={amendments} />}
              {order.terms.approvedSample && (
                <section aria-label="Approved sample on order">
                  <h4>Approved sample</h4>
                  <SampleDetails sample={order.terms.approvedSample as JourneySample} />
                </section>
              )}
              <p>{order.terms.estimatedDate && <>Expected by {order.terms.estimatedDate} ? </>}Payment status unrecorded</p>
              {side === "buyer" && <Link to={deliveryPlanHref+"&order="+order.id}>View Delivery Plan</Link>}
              {side === "buyer" && order.status === "completed" && <ReviewPurchase order={order.id} product={Boolean(requirement.product_id)} />}
              {side === "buyer" && order.status === "completed" && (
                <div className="journey-stack">
                  <div className="actions">
                    <Link className="outline" to={reorderHref(order.id)}>Reorder this design</Link>
                    {order.terms.requirement?.product_id && (
                      <Link to={"/account/bulk-buying?order=" + order.id}>Compare current catalogue offers</Link>
                    )}
                  </div>
                  <SaveDesignForm key={order.id} sourceOrder={order.id}
                    name={order.terms.requirement?.title ?? requirement.title}
                    specifications={reorderSpecifications(order)} />
                </div>
              )}
              <div className="journey-actions">
                {nextOrder && !batchMode && batchQuery.isSuccess && (
                  <button
                    className="button"
                    disabled={mutation.pending}
                    onClick={() => run("fulfil", { state: nextOrder })}
                  >
                    Mark {nextOrder}
                  </button>
                )}
                {order.status === "confirmed" && (
                  <button
                    className="button"
                    disabled={mutation.pending}
                    onClick={() => run("fulfil", { state: "cancelled" })}
                  >
                    Cancel order
                  </button>
                )}
                {side === "buyer" && !batchMode && batchQuery.isSuccess &&
                  ["preparing", "dispatched", "ready", "completed"].includes(
                    order.status,
                  ) && (
                    <button
                      className="button"
                      disabled={mutation.pending}
                      onClick={() => run("fulfil", { state: "disputed" })}
                    >
                      Open fulfillment dispute
                    </button>
                  )}
              </div>
            </div>
          )}
        </>
      )}
      <details>
        <summary>Report conversation</summary>
        <form
          className="journey-form"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              "report",
              { reason: new FormData(event.currentTarget).get("reason") },
              "Report received.",
            );
          }}
        >
          <label>
            Reason
            <textarea name="reason" minLength={10} maxLength={1000} required />
          </label>
          <button className="button" disabled={mutation.pending}>
            Send report
          </button>
        </form>
      </details>
      {mutation.feedback}
    </section>
  );
}

function Journey({ user, side }: { user: string; side: Side }) {
  const location = useLocation();
  const handoff = sourcingDraftSchema.safeParse(location.state?.sourcingDraft);
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const chosen = params.get("thread");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    const channel = marketClient!
      .channel("journey-" + user + "-" + side)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "journey_events" },
        () => {
          void cache.invalidateQueries({ queryKey: ["market"] });
        },
      )
      .subscribe();
    return () => {
      void marketClient!.removeChannel(channel);
    };
  }, [cache, user, side]);
  const list = useQuery({
    queryKey: [
      "market",
      "journey-list",
      user,
      side,
      search,
      page,
      params.get("rfq"),
    ],
    queryFn: async () => {
      let query = marketClient!
        .from("journey_threads")
        .select(
          "id,business_id,rfq_id,invite_state,quote_state,latest_quote,sourcing_businesses(name),journey_rfqs!inner(title,specifications,source_order_id,custom,budget_minor,product_id,variant_id,quantity,unit,destination,delivery_preference,deadline,currency,buyer_id,brief_managed)",
        )
        .order("updated_at", { ascending: false })
        .order("id")
        .range(page * 20, page * 20 + 19);
      query =
        side === "buyer"
          ? query.eq("journey_rfqs.buyer_id", user)
          : query.neq("journey_rfqs.buyer_id", user);
      if (search) query = query.ilike("journey_rfqs.title", "%" + search + "%");
      const rfq = params.get("rfq");
      if (rfq) query = query.eq("rfq_id", rfq);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as Thread[];
    },
    refetchInterval: 15000,
  });
  const updates = useQuery({
    queryKey: ["market", "journey-updates", user, side],
    queryFn: async () => {
      const [events, reads] = await Promise.all([
        marketClient!
          .from("journey_events")
          .select("id,thread_id,kind")
          .eq("recipient_side", side)
          .order("id", { ascending: false })
          .limit(100),
        marketClient!
          .from("journey_reads")
          .select("thread_id,through_event")
          .eq("user_id", user),
      ]);
      if (events.error) throw events.error;
      if (reads.error) throw reads.error;
      const read = new Map(
        reads.data.map((row) => [row.thread_id, Number(row.through_event)]),
      );
      return (events.data as JourneyEvent[]).filter(
        (event) => event.id > (read.get(event.thread_id) ?? 0),
      );
    },
    refetchInterval: 15000,
  });
  const selected = useQuery({
    queryKey: ["market", "journey-selected", user, side, chosen],
    enabled: Boolean(chosen),
    queryFn: async () => {
      let query = marketClient!
        .from("journey_threads")
        .select(
          "id,business_id,rfq_id,invite_state,quote_state,latest_quote,sourcing_businesses(name),journey_rfqs!inner(title,specifications,source_order_id,custom,budget_minor,product_id,variant_id,quantity,unit,destination,delivery_preference,deadline,currency,buyer_id,brief_managed)",
        )
        .eq("id", chosen);
      query =
        side === "buyer"
          ? query.eq("journey_rfqs.buyer_id", user)
          : query.neq("journey_rfqs.buyer_id", user);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      return data as unknown as Thread | null;
    },
    refetchInterval: 15000,
  });
  const active = chosen ? selected.data : list.data?.[0];
  return (
    <div className="journey-stack">
      {side === "buyer" && <Link to="/account/buying-journey">My Buying Journey</Link>}
      {side === "buyer" && (
        <Requirement
          key={[
            params.get("supplier"),
            params.get("product"),
            params.get("variant"),
            params.get("offer"),
            params.get("qty"),
            params.get("assignment"),
            params.get("new"),
            params.get("draft"),
            params.get("region"),
            params.get("craft"),
            params.get("brief"),
            params.get("reorder"),
            params.get("design"),
          ].join(":")}
          user={user}
          supplier={params.get("supplier")}
          product={params.get("product")}
          variant={params.get("variant")}
          offer={params.get("offer")}
          requestedQuantity={buyingQuantity(params.get("qty"))}
          offerDestination={(params.get("city") || params.get("destination") || "").slice(0,120)}
          deliveryDestination={destinationFromParams(params)}
          deliveryMode={params.get("deliveryMode")==="pickup" ? "pickup" : "delivery"}
          offerNotes={(params.get("customNotes") ?? "").slice(0,500)}
          assignment={params.get("assignment")}
          startOpen={params.has("new")}
          draft={handoff.success ? handoff.data : undefined}
          draftId={params.get("draft")}
          regionalCraft={findRegionalCraft(params.get("region"), params.get("craft"))}
          makerBrief={params.get("brief")?.trim().slice(0, 120)}
          sourceOrder={params.get("reorder")}
          designId={params.get("design")}
          submitted={(id) => {
            setPage(0);
            setSearch("");
            setParams({ rfq: id });
          }}
        />
      )}
      <div className="journey-layout">
        <aside className="journey-panel journey-stack">
          <h2>Conversations</h2>
          <label>
            Find by requirement
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </label>
          {params.has("rfq") && (
            <Link to="/account/journey" onClick={() => setPage(0)}>
              Show all requirements
            </Link>
          )}
          {list.isError && <p role="alert">Unable to load conversations.</p>}
          {list.isPending && <p role="status">Loading conversations</p>}
          {list.data?.length === 0 && <p>No conversations match.</p>}
          {list.data?.map((thread) => (
            <Link
              key={thread.id}
              aria-current={active?.id === thread.id ? "true" : undefined}
              to={
                "?" +
                new URLSearchParams({
                  ...Object.fromEntries(params),
                  thread: thread.id,
                })
              }
            >
              {thread.journey_rfqs.title} ·{" "}
              {thread.sourcing_businesses?.name ?? "Supplier"}
            </Link>
          ))}
          <div className="journey-actions">
            {page > 0 && (
              <button className="button" onClick={() => setPage(page - 1)}>
                Previous
              </button>
            )}
            {list.data?.length === 20 && (
              <button className="button" onClick={() => setPage(page + 1)}>
                Next
              </button>
            )}
          </div>
          <h3>Unread updates</h3>
          {updates.isError && <p role="alert">Unable to load updates.</p>}
          {updates.data?.length === 0 && <p>You are up to date.</p>}
          {updates.data?.slice(0, 10).map((update) => (
            <Link key={update.id} to={"?thread=" + update.thread_id}>
              {update.kind}
            </Link>
          ))}
        </aside>
        <div className="journey-stack">
          {chosen && selected.isPending && (
            <p role="status">Loading conversation</p>
          )}
          {chosen && (selected.isError || selected.data === null) && (
            <p role="alert">Conversation unavailable.</p>
          )}
          {active && side === "buyer" && (
            <LiveComparison user={user} thread={active} />
          )}
          {active && (
            <ThreadDetail
              key={active.id}
              thread={active}
              user={user}
              side={side}
              notifications={
                updates.data?.filter(
                  (event) => event.thread_id === active.id,
                ) ?? []
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}

function LiveComparison({ user, thread }: { user: string; thread: Thread }) {
  const history = useBriefRevisions(thread.rfq_id, user);
  const [params] = useSearchParams();
  const project = params.get("project");
  const [open, setOpen] = useState(params.get("compare") === "1");
  const [differences, setDifferences] = useState(false);
  const requirement = thread.journey_rfqs;
  const quotes = useQuery({
    queryKey: ["market", "journey-compare", user, thread.rfq_id],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await marketClient!
        .from("journey_threads")
        .select(
          "id,quote_state,sourcing_businesses(name),quote:journey_quote_revisions!journey_threads_latest_quote_fkey(*)",
        )
        .eq("rfq_id", thread.rfq_id)
        .not("latest_quote", "is", null);
      if (error) throw error;
      return data as unknown as {
        id: string;
        quote_state: string;
        sourcing_businesses: { name: string } | null;
        quote: Quote;
      }[];
    },
    refetchInterval: 15000,
  });
  const now = new Date();
  const rows =
    quotes.data?.map((item) => {
      const quote = item.quote;
      const fee = (amount: number | null) => amount ?? ("pending" as const);
      const report = evaluateQuote(
        {
          id: quote.id,
          revision: quote.revision,
          supplier: item.sourcing_businesses?.name ?? "Supplier",
          location: requirement.destination,
          role: "Supplier",
          currency: quote.currency,
          moq: quote.moq,
          unit: requirement.unit,
          tiers: [
            { quantity: quote.moq, minor: quote.unit_minor },
            ...quote.tiers,
          ].reverse(),
          destinations: quote.delivery_supported
            ? [requirement.destination]
            : [],
          fees: {
            Shipping: fee(quote.shipping_minor),
            Tax: fee(quote.tax_minor),
            Duties: fee(quote.duties_minor),
            Other: fee(quote.other_minor),
            Packaging: quote.other_minor === null ? "pending" : "included",
            Insurance: quote.other_minor === null ? "pending" : "included",
          },
          lead: quote.production_days,
          transit:
            quote.transit_days ?? (quote.method === "pickup" ? 0 : undefined),
          custom: Boolean(quote.custom_terms.trim()),
          validUntil: quote.expires_at,
        },
        {
          quantity: requirement.quantity,
          unit: requirement.unit,
          destination: requirement.destination,
          deadline: requirement.deadline ?? undefined,
          custom: requirement.custom,
        },
        now,
      );
      return { ...item, report };
    }) ?? [];
  const cells: {
    label: string;
    value: (item: (typeof rows)[number]) => string;
  }[] = [
    { label: "Revision", value: ({ quote }) => String(quote.revision) },
    {
      label: "Quote status",
      value: ({ quote_state, report }) =>
        report.expired ? "Expired" : quote_state.replaceAll("_", " "),
    },
    { label: "Currency", value: ({ quote }) => quote.currency },
    {
      label: "Minimum order quantity",
      value: ({ quote }) => String(quote.moq),
    },
    {
      label: "Unit price at requested quantity",
      value: ({ report, quote }) => price(report.unit ?? null, quote.currency),
    },
    {
      label: "Items subtotal",
      value: ({ report, quote }) =>
        price(report.subtotal ?? null, quote.currency),
    },
    {
      label: "Shipping",
      value: ({ quote }) => price(quote.shipping_minor, quote.currency),
    },
    {
      label: "Tax",
      value: ({ quote }) => price(quote.tax_minor, quote.currency),
    },
    {
      label: "Duties",
      value: ({ quote }) => price(quote.duties_minor, quote.currency),
    },
    {
      label: "Other applicable charges",
      value: ({ quote }) => price(quote.other_minor, quote.currency),
    },
    {
      label: "Total",
      value: ({ report, quote }) => price(report.total ?? null, quote.currency),
    },
    { label: "Fulfillment", value: ({ quote }) => quote.method },
    {
      label: "Quoted estimate",
      value: ({ report }) =>
        report.estimate === undefined ? "Pending" : report.estimate + " days",
    },
    { label: "Deadline suitability", value: ({ report }) => report.timeline },
    {
      label: "Custom terms",
      value: ({ quote }) => quote.custom_terms || "Pending",
    },
  ];
  return (
    <details
      className="journey-panel"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Compare supplier quotes</summary>
      {open && (
        <>
          <p>
            {requirement.quantity} {requirement.unit} ·{" "}
            {requirement.destination}. Amounts are shown in the quoted currency.
          </p>
          {quotes.isPending && <p role="status">Loading quotes</p>}
          {quotes.isError && <p role="alert">Unable to load comparison.</p>}
          {quotes.isSuccess && !rows.length && (
            <p>Supplier quotes will appear here.</p>
          )}
          {!!rows.length && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={differences}
                  onChange={(event) => setDifferences(event.target.checked)}
                />{" "}
                Show differences only
              </label>
              <SupplierQuoteTable
                quotes={rows}
                rows={cells}
                differences={differences}
                heading={(item) => item.sourcing_businesses?.name ?? "Supplier"}
                actions={(item) => (
                  <div className="actions">
                    <Link to={"?thread=" + item.id + (project ? "&project=" + encodeURIComponent(project) : "")}>Review quote</Link>
                    {history.data?.find(({ id }) => id === item.quote.brief_revision_id) && <span>Based on brief v{history.data.find(({ id }) => id === item.quote.brief_revision_id)!.version}</span>}
                    {history.data?.[0] && history.data[0].id !== item.quote.brief_revision_id && <span>Updated quote needed</span>}
                    {project && history.data?.[0]?.id === item.quote.brief_revision_id && <Link to={projectHref(project) + "&pick=" + encodeURIComponent(item.quote.id)}>Choose for Project</Link>}
                  </div>
                )}
              />
            </>
          )}
        </>
      )}
    </details>
  );
}

export default function BuyerSellerJourney({
  side = "buyer",
}: {
  side?: Side;
}) {
  if (!marketClient && side === "buyer") return <Page translateTitle title="Buyer workspace">
    <div className="journey-stack">
      <p>Connected Marketplace is unavailable. You can continue in <Link to="/shop">Demo Mode</Link>.</p>
      <details className="record journey-stack">
        <summary>Illustrative order change</summary>
        <p>Demo Mode · Example agreement for 100 baskets. Sixty are complete. The maker and buyer agree to change the handle size on the next 40.</p>
        <ProductionAllocations originalQuantity={100} specification="12 cm handle" readyDate="2027-01-08" completed={60}
          amendments={[{
            id: "demo-amendment", request_id: "demo-request", proposal_id: "demo-proposal", version: 1,
            accepted_at: "", accepted_by: "", first_unit: 61, last_unit: 100, effective_quantity: 100,
            completed_at_acceptance: 60, specification: "15 cm handle", ready_date: "2027-01-10",
            cost_delta_minor: 0, currency: "INR",
          }]} />
      </details>
    </div>
  </Page>;
  return (
    <MarketGate
      title={side === "buyer" ? "Buyer workspace" : "Seller enquiries"}
    >
      {(session) => (
        <Journey
          key={session.user.id + side}
          user={session.user.id}
          side={side}
        />
      )}
    </MarketGate>
  );
}
