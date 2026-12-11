import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { marketClient } from "./market-foundation";
import { PdpSection, PdpSectionJump } from "./pdp-content";
import { accessoryHref, groupKeys, packageGroups, packageIsIncomplete, type PublishedPackage } from "./product-box-contents";

export function usePublishedPackage(product:string,variant:string|undefined,offer:string|null) {
  return useQuery({
    queryKey:["market","product-package",product,variant,offer],
    enabled:!!variant,
    refetchOnMount:"always",
    refetchOnWindowFocus:"always",
    queryFn:async()=>{
      const {data,error}=await marketClient!.rpc("read_product_package",{p_product:product,p_variant:variant,p_offer:offer});
      if(error) throw error;
      return data as PublishedPackage|null;
    },
  });
}

export const boxSectionId="pdp-box-contents";

export function BoxSummary({box,pending=false,error=false}:{box?:PublishedPackage|null;pending?:boolean;error?:boolean}) {
  const included=box?.contents.included;
  const required=box?.contents.required;
  return <div className="pdp-box-summary">
    <p><strong>In the box</strong> · {error ? "Could not load contents" : pending ? "Checking contents" :
      included?.status==="items" ? included.items.slice(0,2).map(item=>
        (item.quantity===null ? "" : item.quantity+" × ")+item.name).join(", ") :
        included?.status==="none" ? "No items listed as included" : "Box contents not confirmed"}
      {included?.status==="items" && <> · {included.items.length} {included.items.length===1 ? "item type" : "item types"}</>}
      {required?.status==="items" && <> · Separate items required</>}
      {box?.demo && <> · Demo contents</>}
    </p>
    <PdpSectionJump id={boxSectionId} label="View full contents" />
  </div>;
}

export function BoxDetails({box,variant,pending=false,error=false,retry,ask,offerName,offerUnavailable=false}:{
  box?:PublishedPackage|null;variant:string;pending?:boolean;error?:boolean;retry?:()=>void;ask?:(origin:HTMLElement)=>void;offerName?:string;offerUnavailable?:boolean;
}) {
  const incomplete=box && packageIsIncomplete(box.contents);
  return <PdpSection id={boxSectionId} title="In the Box & What You Need">
    <div className="market-stack pdp-box-details">
      <p>{variant} · Contents per sales unit{offerName && <> · Selected offer from {offerName}</>}</p>
      {offerUnavailable && <p role="status">Selected offer is no longer available. Showing standard SKU information.</p>}
      {pending && <p role="status">Checking current package contents</p>}
      {error && <><p role="alert">Could not load package contents.</p><button type="button" className="outline" onClick={retry}>Retry contents</button></>}
      {!pending && !error && !box && <p>Box contents not confirmed</p>}
      {box && !error && <>
        <p>{box.demo ? "Demo contents · Illustrative example" : box.offer ? "Bundle supplied by "+box.source : "Standard SKU contents · Confirmed by "+box.source}
          {box.publishedAt && <> · Updated <time dateTime={box.publishedAt}>{new Date(box.publishedAt).toLocaleDateString()}</time></>}</p>
        {groupKeys.map(group=>{
          const {status,items}=box.contents[group];
          return <div key={group} className="pdp-box-group">
            <h3>{packageGroups[group]}</h3>
            {status==="unknown" ? <p>Not confirmed</p> : status==="none" ? <p>{group==="included" ?
              "Publisher confirms no included items" : group==="required" ? "No separately required items" : "No optional accessories listed"}</p> :
              <ul>{items.map(item=><li key={item.id}>
                <strong>{item.quantity!==null && item.quantity+" × "}{item.name}</strong>
                {item.quantity!==null && item.unit && <> · {item.unit}</>}
                {group==="required" && <> · Not included</>}
                {item.note && <p>{item.note}</p>}
                {item.accessory && <><p>{item.accessory.evidence}</p><Link to={accessoryHref(item.accessory)}>View compatible {item.name}</Link></>}
              </li>)}</ul>}
          </div>;
        })}
      </>}
      {!pending && !error && (!box || incomplete || box.contents.required.items.some(item=>!item.accessory)) &&
        (ask ? <button type="button" className="outline" onClick={event=>ask(event.currentTarget)}>Ask what’s included</button> :
          <PdpSectionJump id="pdp-questions" label="Ask what’s included" />)}
    </div>
  </PdpSection>;
}
