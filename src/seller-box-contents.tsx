import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {marketClient} from "./market-foundation";
import {useMarketMutation} from "./market-account";
import {emptyPackage,groupKeys,packageError,packageGroups,packageIsIncomplete,type PackageContents,type PackageGroup,type PackageRow} from "./product-box-contents";

type PackageState={draft:PackageContents|null;published:PackageContents|null;version:number};
type Scope={business:string;product:string;variant:string;offer:string|null};
type PackageOffer={id:string;method:string;published:boolean};
function packageArgs(scope:Scope) {
  return {p_business:scope.business,p_product:scope.product,p_variant:scope.variant,p_offer:scope.offer};
}
async function readPackage(scope:Scope) {
  const {data,error}=await marketClient!.rpc("product_package_action",{...packageArgs(scope),p_action:"read"});
  if(error) throw error;
  return data as PackageState;
}

function SellerPackageForm({initial,scope,canWithdraw,mayPublish}:{initial:PackageState;scope:Scope;canWithdraw:boolean;mayPublish:boolean}) {
  const [values,setValues]=useState(()=>initial.draft ?? initial.published ?? emptyPackage());
  const [current,setCurrent]=useState(initial);
  const [ack,setAck]=useState(false);
  const mutation=useMarketMutation();
  const dirty=JSON.stringify(values)!==JSON.stringify(current.draft);
  function changeGroup(group:PackageGroup,next:PackageContents[PackageGroup]){
    setValues(previous=>({...previous,[group]:next}));
  }
  function changeRow(group:PackageGroup,index:number,next:PackageRow) {
    const items=values[group].items.map((row,i)=>i===index ? next : row);
    changeGroup(group,{status:"items",items});
  }
  function move(group:PackageGroup,index:number,direction:number) {
    const items=[...values[group].items];
    [items[index],items[index+direction]]=[items[index+direction],items[index]];
    changeGroup(group,{status:"items",items});
  }
  function remove(group:PackageGroup,index:number) {
    const items=values[group].items.filter((_,i)=>i!==index);
    changeGroup(group,{status:items.length ? "items" : "unknown",items});
  }
  function moveGroup(group:PackageGroup,index:number,next:PackageGroup) {
    const row={...values[group].items[index]};
    if(next==="included") delete row.accessory;
    const remaining=values[group].items.filter((_,i)=>i!==index);
    setValues({...values,[group]:{status:remaining.length ? "items" : "unknown",items:remaining},
      [next]:{status:"items",items:[...values[next].items,row]}});
  }
  function act(action:"save"|"publish"|"withdraw") {
    void mutation.run(async()=>{
      const errorText=action==="save" && packageError(values);
      if(errorText) throw new Error(errorText);
      const {data,error}=await marketClient!.rpc("product_package_action",{
        ...packageArgs(scope),p_action:action,p_version:current.version,p_contents:action==="save" ? values : null,p_ack:ack,
      });
      if(error) throw error;
      setCurrent(data as PackageState);
      setAck(false);
    },action==="save" ? "Draft saved." : action==="publish" ? "Package published." : "Package withdrawn.");
  }
  return <div className="market-stack">
    <p>{current.published ? "A published package is visible to buyers." : "No published package for this selection."}</p>
    {groupKeys.map(group=><fieldset className="record market-stack" key={group}>
      <legend>{packageGroups[group]}</legend>
      <label>{packageGroups[group]} status<select value={values[group].status} onChange={event=>{
        const status=event.target.value as PackageContents[PackageGroup]["status"];
        changeGroup(group,{status,items:status==="items" ? values[group].items : []});
      }}><option value="unknown">Not provided</option><option value="none">Confirmed none</option><option value="items">Confirmed items</option></select></label>
      {values[group].items.map((row,index)=><div className="record market-stack" key={row.id}>
        <label>Item name<input maxLength={100} value={row.name} onChange={event=>changeRow(group,index,{...row,name:event.target.value})} /></label>
        <div className="journey-fields">
          <label>Quantity<input type="number" min={1} max={1000000} step={1} value={row.quantity ?? ""} onChange={event=>
            changeRow(group,index,{...row,quantity:event.target.value==="" ? null : Number(event.target.value)})} /></label>
          <label>Unit<input maxLength={24} value={row.unit} onChange={event=>changeRow(group,index,{...row,unit:event.target.value})} /></label>
        </div>
        <label>Notes<textarea maxLength={600} value={row.note} onChange={event=>changeRow(group,index,{...row,note:event.target.value})} /></label>
        {group!=="included" && <>
          <label><input type="checkbox" checked={!!row.accessory} onChange={event=>{
            const next={...row};
            if(event.target.checked) next.accessory={product:"",variant:"",evidence:""}; else delete next.accessory;
            changeRow(group,index,next);
          }} /> Link a confirmed compatible SKU</label>
          {row.accessory && <div className="journey-fields">
            {(["product","variant","evidence"] as const).map(key=><label key={key}>{key==="evidence" ? "Compatibility evidence" : "Accessory "+key+" ID"}
              <input maxLength={key==="evidence" ? 400 : 100} value={row.accessory![key]} onChange={event=>
                changeRow(group,index,{...row,accessory:{...row.accessory!,[key]:event.target.value}})} />
            </label>)}
          </div>}
        </>}
        <div className="actions">
          <button type="button" className="outline" disabled={!index} onClick={()=>move(group,index,-1)}>Move up</button>
          <button type="button" className="outline" disabled={index===values[group].items.length-1} onClick={()=>move(group,index,1)}>Move down</button>
          <button type="button" className="outline" onClick={()=>remove(group,index)}>Remove item</button>
          <label>Move to group<select value={group} onChange={event=>moveGroup(group,index,event.target.value as PackageGroup)}>
            {groupKeys.map(key=><option key={key} value={key}>{packageGroups[key]}</option>)}
          </select></label>
        </div>
      </div>)}
      <button type="button" className="outline" disabled={values[group].items.length>=20} onClick={()=>changeGroup(group,{status:"items",items:[
        ...values[group].items,{id:crypto.randomUUID(),name:"",quantity:1,unit:"piece",note:""},
      ]})}>Add {group==="included" ? "included item" : group==="required" ? "required item" : "optional accessory"}</button>
    </fieldset>)}
    <button type="button" className="outline" disabled={mutation.pending || !dirty} onClick={()=>act("save")}>Save package draft</button>
    {current.draft && <details className="record">
      <summary>Review saved package draft</summary>
      {groupKeys.map(group=><div key={group}><h4>{packageGroups[group]}</h4>
        <p>{current.draft![group].status==="unknown" ? "Not provided" : current.draft![group].status==="none" ? "Confirmed none" :
          current.draft![group].items.map(row=>[row.quantity,row.unit,row.name,row.note,row.accessory?.evidence].filter(Boolean).join(" ")).join(" · ")}</p>
      </div>)}
      {packageIsIncomplete(current.draft) && <label><input type="checkbox" checked={ack} onChange={event=>setAck(event.target.checked)} /> I confirm some package details are unprovided.</label>}
      <button type="button" className="button" disabled={!mayPublish || mutation.pending || dirty || (packageIsIncomplete(current.draft) && !ack)} onClick={()=>act("publish")}>Publish package</button>
    </details>}
    {canWithdraw && current.published && <button type="button" className="outline" disabled={mutation.pending} onClick={()=>act("withdraw")}>Withdraw published package</button>}
    {mutation.feedback}
  </div>;
}

export function SellerBoxContents({business,product,variant,variantName,offers,canManage,mayPublish}:{
  business:string;product:string;variant:string;variantName:string;offers:PackageOffer[];canManage:boolean;mayPublish:boolean;
}) {
  const [open,setOpen]=useState(false);
  const [offer,setOffer]=useState<string|null>(null);
  const [revision,setRevision]=useState(0);
  const scope={business,product,variant,offer};
  const query=useQuery({enabled:open,queryKey:["market","package-editor",business,product,variant,offer],queryFn:()=>readPackage(scope)});
  const standard=useQuery({enabled:open && !!offer,queryKey:["market","package-editor",business,product,variant,null],
    queryFn:()=>readPackage({...scope,offer:null})});
  return <details className="record market-stack" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>In the box · {variantName}</summary>
    {open && <>
      {canManage && offers.some(entry=>entry.published) && <label>Package applies to<select value={offer ?? ""} onChange={event=>setOffer(event.target.value || null)}>
        <option value="">Standard SKU contents</option>
        {offers.filter(entry=>entry.published).map(entry=><option key={entry.id} value={entry.id}>{entry.method} · {entry.id.slice(-8)}</option>)}
      </select></label>}
      {offer && <p>Enter the complete seller bundle. Published standard contents: {standard.data?.published?.included.items.map(row=>row.name).join(", ") || "Unavailable"}.</p>}
      {query.isPending && <p role="status">Loading package editor</p>}
      {query.isError && <p role="alert">Could not load this package.</p>}
      <button type="button" className="outline" onClick={()=>void query.refetch().then(result=>{if(result.isSuccess) setRevision(value=>value+1);})}>Reload package</button>
      {query.data && <SellerPackageForm key={(offer ?? "sku")+":"+revision} initial={query.data} scope={scope} canWithdraw={canManage} mayPublish={mayPublish} />}
    </>}
  </details>;
}
