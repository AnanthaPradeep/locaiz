import { useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { money } from "./catalog";
import { marketClient } from "./market-foundation";
import { VariantRestock } from "./restock-alerts";
import { formatMinor } from "./sourcing/catalog";
import { publishedCatalogue } from "./sourcing/repository";
import { useVariantAvailability } from "./variant-availability";
import { comparisonAttributes, comparisonPair, variantPriceDifference, type VariantPrice } from "./variant-comparison";

export type ComparedVariant = {
  id: string;
  name: string;
  image?: string;
  attributes?: Record<string,unknown>;
  demo?: { sku:string; priceMinor:number; stock:number };
};

type ComparisonProps = {
  product: string;
  name: string;
  variants: ComparedVariant[];
  selected: string;
  choose: (id:string)=>void;
  supplier?: string | null;
};

type VariantColumn = {
  price: VariantPrice|null;
  priceLabel: ReactNode;
  availability: ReactNode;
  buying: ReactNode;
};

function useConnectedColumn(product:string, variant:string, enabled:boolean) {
  const availability=useVariantAvailability(product,variant,enabled);
  const offers=useQuery({
    queryKey:["market","variant-comparison-offers",product,variant],
    enabled,
    refetchOnMount:"always",
    queryFn:()=>publishedCatalogue(marketClient!).offers({productId:product,variantId:variant,includeTiers:true}),
  });
  const offer=offers.data?.total===1 ? offers.data.items[0] : undefined;
  const price=offer && offer.unit_price_minor!==null && !offers.isFetching && !offers.isError ? {
    amountMinor:offer.unit_price_minor, currency:offer.currency, supplier:offer.sourcing_businesses.id,
    method:offer.method, moq:offer.minimum_quantity, tiered:!!offer.sourcing_price_tiers?.length,
    custom:offer.custom_order || offer.method==="Quote only",
  } : null;
  const priceLabel=offers.isError ? <>Price could not be confirmed. <button type="button" className="text-link" onClick={()=>void offers.refetch()}>Retry price</button></> :
    offers.isFetching ? "Checking offers…" :
    (offers.data?.total ?? 0)>1 ? "Multiple offers available" :
    price ? formatMinor(price.amountMinor,price.currency)+" per unit" :
    offer ? "Quote required" : "Price not confirmed";
  const inventoryLabel=availability.isError ? <>Unable to confirm current availability. <button type="button" className="text-link" onClick={()=>void availability.refetch()}>Retry stock</button></> :
    availability.isFetching ? "Checking availability…" :
    availability.data==="available" ? "Available" : availability.data==="sold_out" ? "Out of stock" : "Availability not confirmed";
  const terms=offer ? offer.method+" · Minimum order "+offer.minimum_quantity+(price?.tiered ? " · Quantity tiers available" : "") :
    (offers.data?.total ?? 0)>1 ? offers.data!.total+" published offers · Compare offer terms on PDP" : "Supplier enquiry";
  return {price,priceLabel,availability:inventoryLabel,buying:terms} satisfies VariantColumn;
}

function demoColumn(variant:ComparedVariant):VariantColumn {
  const demo=variant.demo!;
  const price={amountMinor:demo.priceMinor,currency:"INR"};
  return {
    price, priceLabel:money(demo.priceMinor/100),
    availability:demo.stock>0 ? demo.stock+" in demo stock" : "Out of demo stock",
    buying:demo.stock>0 ? "Demo retail" : "Choose this variant to see recovery options",
  };
}

function ComparisonTable({pair,columns,selected,choose,product,supplier}: {
  pair:[ComparedVariant,ComparedVariant];columns:[VariantColumn,VariantColumn];
} & Pick<ComparisonProps,"selected"|"choose"|"product"|"supplier">) {
  const rows=comparisonAttributes(pair[0].attributes ?? {},pair[1].attributes ?? {});
  const difference=variantPriceDifference(columns[0].price,columns[1].price);
  const moreExpensive=difference!==null && difference<0 ? pair[0] : pair[1];
  return <>
    <p className="variant-price-difference" role="status">
      {difference===null ? "Prices not directly comparable" : difference===0 ? "Same price" :
        moreExpensive.name+" costs "+(pair[0].demo && pair[1].demo ? money(Math.abs(difference)/100) :
          formatMinor(Math.abs(difference),columns[0].price!.currency))+" more"}
    </p>
    <table className="variant-comparison-table" aria-label="Variant details">
      <thead><tr><th scope="col">Details</th>{pair.map(variant=><th key={variant.id} scope="col">
        {variant.image && <img src={variant.image} alt="" width={120} height={90} onError={event=>{event.currentTarget.hidden=true;}} />}
        {variant.name}
        {variant.id===selected && <small>Currently selected</small>}
      </th>)}</tr></thead>
      <tbody>
        <tr><th scope="row">Price</th>{columns.map((column,index)=><td key={pair[index].id}>{column.priceLabel}</td>)}</tr>
        <tr><th scope="row">Availability</th>{columns.map((column,index)=><td key={pair[index].id} aria-live="polite">{column.availability}</td>)}</tr>
        <tr><th scope="row">SKU</th>{pair.map(variant=><td key={variant.id}>{variant.demo?.sku ?? variant.id}</td>)}</tr>
        {rows.map(row=><tr key={row.label}><th scope="row">{row.label}{row.different && <small>Differs</small>}</th>
          <td>{row.left ?? "Not specified"}</td><td>{row.right ?? "Not specified"}</td></tr>)}
        <tr><th scope="row">Buying options</th>{columns.map((column,index)=><td key={pair[index].id}>{column.buying}</td>)}</tr>
        <tr><th scope="row">Actions</th>{pair.map(variant=><td key={variant.id}>
          <div className="variant-comparison-actions">
            <button type="button" className="outline" aria-label={"Choose "+variant.name} onClick={()=>choose(variant.id)}>Choose this variant</button>
            {supplier && <Link to={"/account/journey?"+new URLSearchParams({supplier,product,variant:variant.id})}
              aria-label={"Ask supplier about "+variant.name}>Ask supplier</Link>}
            {!variant.demo && marketClient && <VariantRestock product={product} variant={variant.id} label={variant.name}
              fromNotification={false} showAvailability={false} />}
          </div>
        </td>)}</tr>
      </tbody>
    </table>
    {rows.length===0 && <p className="muted">No additional variant-specific differences are listed.</p>}
  </>;
}

function ComparisonBody({initial,...props}: ComparisonProps & {initial:[string,string]}) {
  const [choices,setChoices]=useState(initial);
  const first=props.variants.find(variant=>variant.id===choices[0]);
  const second=props.variants.find(variant=>variant.id===choices[1]);
  const connected=Boolean(first && second && !first.demo && !second.demo && marketClient);
  const firstColumn=useConnectedColumn(props.product,choices[0],connected);
  const secondColumn=useConnectedColumn(props.product,choices[1],connected);
  if (!first || !second) return <p role="status">A variant is no longer listed. Close and reopen the comparison to select current options.</p>;
  return <>
    {props.variants.length>2 && <div className="variant-comparison-selectors">
      {choices.map((choice,index)=><label key={index}>{"Variant "+(index+1)}
        <select aria-label={"Comparison variant "+(index+1)} value={choice} onChange={event=>{
          const next=event.target.value;
          setChoices(index===0 ? [next,choices[1]] : [choices[0],next]);
        }}>
          {props.variants.filter(variant=>variant.id!==choices[1-index]).map(variant=>
            <option key={variant.id} value={variant.id}>{variant.name}</option>)}
        </select>
      </label>)}
    </div>}
    <ComparisonTable {...props} pair={[first,second]} columns={[
      first.demo ? demoColumn(first) : firstColumn,
      second.demo ? demoColumn(second) : secondColumn,
    ]} />
  </>;
}

export function VariantComparison(props:ComparisonProps) {
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const focusVariant=useRef(false);
  const initial=comparisonPair(props.variants.map(variant=>variant.id),props.selected);
  if (!initial) return null;
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger asChild><button ref={trigger} type="button" className="outline variant-compare-trigger">Compare variants</button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="overlay" />
      <Dialog.Content className="dialog variant-comparison-dialog" onCloseAutoFocus={event=>{
        if (!focusVariant.current) return;
        focusVariant.current=false;
        const select=trigger.current?.closest(".pdp-purchase-controls")?.querySelector<HTMLSelectElement>('select[aria-label="Variant"]');
        if (select) {
          event.preventDefault();
          select.focus();
        }
      }}>
        <div className="variant-comparison-heading">
          <Dialog.Title>Compare variants</Dialog.Title>
          <Dialog.Close className="outline">Close</Dialog.Close>
        </div>
        <p>{props.name}</p>
        <Dialog.Description>Compare prices, availability and product details before choosing.</Dialog.Description>
        {open && <ComparisonBody {...props} initial={initial} choose={id=>{
          if (!props.variants.some(variant=>variant.id===id)) return;
          focusVariant.current=true;
          props.choose(id);
          setOpen(false);
        }} />}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
