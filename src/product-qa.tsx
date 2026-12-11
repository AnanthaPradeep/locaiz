import { useState,type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { marketClient } from "./market-foundation";
import { useMarketMutation,useMarketSession } from "./market-account";
import { productQaEnquiry } from "./product-qa-model";
import { ChevronDown } from "lucide-react";

const topics={
  measurements:"Dimensions & measurements",materials:"Materials",finish:"Finish",care:"Care",customisation:"Customisation",
  packaging:"Packaging",compatibility:"Compatibility",box:"Box contents",connectivity:"Connectivity",warranty:"Warranty",
  setup:"Setup",accessories:"Accessories",mounting:"Mounting",documentation:"Documentation",operating:"Operating requirements",
  other:"Other product question",
};
const topicName=(topic:string)=>topics[topic as keyof typeof topics] ?? topics.other;
function categoryTopics(category:string) {
  const keys=/tech|electronic|computer|audio/i.test(category) ? ["compatibility","box","connectivity","warranty","setup","accessories"] :
    /tool|industrial|machine/i.test(category) ? ["measurements","materials","compatibility","mounting","documentation","operating"] :
      ["measurements","materials","finish","care","customisation","packaging"];
  return [...keys,"other"];
}

type Recipient={id:string;name:string;offer?:string;method?:string};
type Publication={id:string;variant_id:string|null;scope:"variant"|"all_variants"|"offer";topic:string;question:string;
  answer:string;source:string;answered_at:string;offer_id:string|null};
type Question={id:string;product_id:string;variant_id:string;business_id:string;offer_id:string|null;topic:string;
  question:string;reply:string|null;state:string;version:number;draft:{scope:Publication["scope"];question:string;answer:string}|null;
  created_at:string;public_visible:boolean;product_name:string|null;variant_name:string|null;offer_method:string|null};
const states:Record<string,string>={pending:"Awaiting reply",replied:"Replied privately",review:"Awaiting publication",published:"Published",closed:"Closed"};
const dateLabel=(value:string)=>new Date(value).toLocaleDateString();

async function qaAction(action:string,id:string,payload:object) {
  const {error}=await marketClient!.rpc("product_qa_action",{p_action:action,p_id:id,p_payload:payload});
  if(error) throw error;
}

function Pages({page,next,change}:{page:number;next:boolean;change:(page:number)=>void}) {
  return (page>0 || next) && <div className="actions">
    <button type="button" className="outline" disabled={!page} onClick={()=>change(page-1)}>Previous</button>
    <span>Page {page+1}</span>
    <button type="button" className="outline" disabled={!next} onClick={()=>change(page+1)}>Next</button>
  </div>;
}

function AskProductQuestion({user,product,variant,variantName,category,recipients,quantity,initialTarget,initialTopic}:{
  user:string;product:string;variant:string;variantName:string;category:string;recipients:Recipient[];quantity:number;initialTarget?:string|null;initialTopic?:string|null;
}) {
  const mutation=useMarketMutation();
  const [id,setId]=useState(()=>crypto.randomUUID());
  const [targetId,setTargetId]=useState(initialTarget ?? null);
  const target=targetId===null && recipients.length===1 ? recipients[0] : recipients.find(r=>(r.offer ?? r.id)===targetId);
  const [page,setPage]=useState(0);
  const own=useQuery({
    queryKey:["market","product-qa-buyer",user,product,variant,page],
    queryFn:async()=>{
      const {data,error}=await marketClient!.from("market_product_questions").select("id,topic,question,reply,state,created_at,business_id,offer_id")
        .eq("buyer_id",user).eq("product_id",product).eq("variant_id",variant)
        .order("created_at",{ascending:false}).order("id").range(page*10,page*10+10);
      if(error) throw error;
      return data;
    },
  });
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!target) return;
    const form=event.currentTarget;
    const fields=new FormData(form);
    void mutation.run(async()=>{
      await qaAction("ask",id,{product,variant,business:target.id,offer:target.offer ?? null,
        topic:fields.get("topic"),question:String(fields.get("question") ?? "").trim()});
      form.reset();
      setId(crypto.randomUUID());
      setPage(0);
    },"Your question was sent for review. It is private.");
  }
  return <>
    {recipients.length>0 && <details className="record" open={initialTopic==="box" || undefined}>
      <summary>Ask a question</summary>
      <form className="form" onSubmit={submit}>
        <p>Selected variant: {variantName}</p>
        <p>Ask about general product details. Use a private enquiry for custom designs, prices or order terms.</p>
        <label>Send question to<select required value={target?.offer ?? target?.id ?? ""} onChange={event=>setTargetId(event.target.value)}>
          <option value="">Choose a maker or seller</option>
          {recipients.map(r=><option key={r.offer ?? r.id} value={r.offer ?? r.id}>{r.name} · {r.method ?? "Product maker"}</option>)}
        </select></label>
        <label>Question topic<select name="topic" defaultValue={initialTopic==="box" ? "box" : undefined} required>
          {[...new Set([...categoryTopics(category),...(initialTopic==="box" ? ["box"] : [])])].map(topic=><option key={topic} value={topic}>{topicName(topic)}</option>)}
        </select></label>
        <label>Your question<textarea name="question" required minLength={20} maxLength={1000} /></label>
        <div className="actions"><button className="button" disabled={!target || mutation.pending}>Send question to seller</button>
          {target && <Link to={productQaEnquiry(product,variant,quantity,target)}>Continue as enquiry</Link>}
        </div>
        {mutation.feedback}
      </form>
    </details>}
    <h3>Your private questions</h3>
    {own.isPending && <p role="status">Loading your questions</p>}
    {own.isError && <button className="outline" onClick={()=>void own.refetch()}>Retry private questions</button>}
    {own.data?.length===0 && <p>You have no questions for this variant.</p>}
    {own.data?.slice(0,10).map(q=><article className="record market-stack" key={q.id}>
      <p>{states[q.state]} · {dateLabel(q.created_at)}</p>
      <h4>{q.question}</h4>
      {q.reply && <p className="journey-message">{q.reply}</p>}
      {recipients.some(r=>r.id===q.business_id && (r.offer ?? null)===q.offer_id) &&
        <Link to={productQaEnquiry(product,variant,quantity,{id:q.business_id,offer:q.offer_id ?? undefined})}>Continue as enquiry</Link>}
    </article>)}
    <Pages page={page} next={(own.data?.length ?? 0)>10} change={setPage} />
  </>;
}

const demoQuestions:Publication[]=[
  {id:"demo-size",variant_id:"standard",scope:"variant",topic:"measurements",question:"How should I check whether the headphones will fit?",
    answer:"Example: compare an adjustable headband’s published range with your measurements. Ask the seller if the range is unavailable.",
    source:"Illustrative example",answered_at:"2026-12-06",offer_id:null},
  {id:"demo-box",variant_id:null,scope:"all_variants",topic:"box",question:"Where can I check what is included in the box?",
    answer:"Example: ask the seller to confirm the included accessories for the variant you plan to buy.",
    source:"Illustrative example",answered_at:"2026-12-06",offer_id:null},
];

type ProductQuestionsProps={
  product:string;variant:string;variantName:string;category:string;recipients?:Recipient[];quantity?:number;demo?:boolean;initialTarget?:string|null;initialTopic?:string|null;
};

export function ProductQuestions(props:ProductQuestionsProps) {
  return <section aria-labelledby="pdp-questions">
    <details className="record pdp-qa-disclosure" open={props.initialTopic==="box" || undefined}>
      <summary id="pdp-questions">
        <h2>Questions &amp; answers</h2>
        <ChevronDown className="pdp-qa-chevron" size={20} aria-hidden="true" />
      </summary>
      <ProductQuestionsBody key={JSON.stringify([props.product,props.variant])} {...props} />
    </details>
  </section>;
}

function ProductQuestionsBody({product,variant,variantName,category,recipients=[],quantity=1,demo=false,initialTarget,initialTopic}:ProductQuestionsProps) {
  const session=useMarketSession();
  const [topic,setTopic]=useState("");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(0);
  const query=useQuery({
    enabled:!demo,
    refetchOnMount:"always",
    refetchOnWindowFocus:"always",
    queryKey:["market","product-qa-public",product,variant,search,topic,page],
    queryFn:async()=>{
      const {data,error}=await marketClient!.rpc("read_product_qa",{p_product:product,p_variant:variant,p_topic:topic,p_search:search,p_page:page});
      if(error) throw error;
      return data as Publication[];
    },
  });
  const rows=demo ? (product==="studio-headphones" ? demoQuestions.filter(q=>
    (q.variant_id===null || q.variant_id===variant.toLowerCase()) && (!topic || q.topic===topic) &&
    (q.question+" "+q.answer).toLowerCase().includes(search.toLowerCase())) : []) : query.data;
  const signInParams=new URLSearchParams({qaProduct:product,qaVariant:variant,qty:String(quantity)});
  const preferred=recipients.find(r=>(r.offer ?? r.id)===initialTarget) ?? (recipients.length===1 ? recipients[0] : undefined);
  if(preferred) signInParams.set("qaTarget",preferred.offer ?? preferred.id);
  if(preferred?.offer) signInParams.set("boxOffer",preferred.offer);
  if(initialTopic==="box") signInParams.set("qaTopic","box");
  const signIn="/account/sign-in?"+signInParams;
  return <div className="market-stack product-qa">
      <p>{variantName}{demo && " · Demo Q&A"}</p>
      <div className="journey-fields">
        <label>Search questions<input type="search" maxLength={80} value={search} onChange={event=>{setSearch(event.target.value);setPage(0);}} /></label>
        <label>Filter by topic<select value={topic} onChange={event=>{setTopic(event.target.value);setPage(0);}}>
          <option value="">All topics</option>
          {[...new Set([...categoryTopics(category),...(demo ? ["measurements","box"] : [])])].map(key=><option key={key} value={key}>{topicName(key)}</option>)}
        </select></label>
      </div>
      {!demo && query.isPending && <p role="status">Loading product questions</p>}
      {!demo && query.isError && <button className="outline" onClick={()=>void query.refetch()}>Retry product questions</button>}
      {!demo && query.isSuccess && <button className="outline" type="button" disabled={query.isFetching} onClick={()=>void query.refetch()}>Refresh questions</button>}
      {rows?.length===0 && <p role="status">{search || topic ? "No questions match your search." : "No published questions for this variant yet."}</p>}
      {rows?.slice(0,10).map(q=><article className="record market-stack" key={q.id}>
        <p>{topicName(q.topic)} · {q.scope==="all_variants" ? "All variants" : q.scope==="offer" ?
          "Seller offer"+(recipients.find(r=>r.offer===q.offer_id)?.method ? " · "+recipients.find(r=>r.offer===q.offer_id)!.method : "") : variantName}</p>
        <h3>{q.question}</h3>
        <p className="journey-message">{q.answer}</p>
        <p>{demo ? q.source : (q.scope==="offer" ? "Answered by seller" : "Answered by product maker")+" · "+q.source+" · "+dateLabel(q.answered_at)}</p>
      </article>)}
      <Pages page={page} next={(rows?.length ?? 0)>10} change={setPage} />
      {demo ? <p>Sample questions illustrate the experience. Live questions require a connected listing.</p> :
        session ? <AskProductQuestion key={JSON.stringify([session.user.id,initialTarget,initialTopic])} user={session.user.id} product={product} variant={variant} variantName={variantName} category={category}
          recipients={recipients} quantity={quantity} initialTarget={initialTarget} initialTopic={initialTopic} /> :
          session===null && recipients.length>0 && <Link className="outline" to={signIn}>Sign in to ask a question</Link>}
  </div>;
}

function SellerQuestion({q,canPublish,refresh}:{q:Question;canPublish:boolean;refresh:()=>void}) {
  const mutation=useMarketMutation();
  function submit(action:string,event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    run(action,{question:fields.get("question"),answer:fields.get("answer"),scope:fields.get("scope"),confirmed:fields.has("confirmed")});
  }
  function run(action:string,payload:object={}) {
    void mutation.run(async()=>{await qaAction(action,q.id,{...payload,version:q.version});},"Question updated.");
  }
  return <article className="record market-stack product-qa">
    <Link to={"/listing/shop/"+encodeURIComponent(q.product_id)+"?"+new URLSearchParams({sku:q.variant_id})}>
      {q.product_name ?? q.product_id} · {q.variant_name ?? q.variant_id}
    </Link>
    <p>{q.offer_id ? q.offer_method ?? "Seller offer" : "Product maker"} · {topicName(q.topic)} · {dateLabel(q.created_at)} · {states[q.state]}</p>
    <h3>{q.question}</h3>
    {q.state!=="closed" && <>
      <details><summary>Reply privately</summary>
        <form className="form" onSubmit={event=>submit("reply",event)}>
          <label>Private reply<textarea name="answer" defaultValue={q.reply ?? ""} minLength={3} maxLength={2000} required /></label>
          <button className="button" disabled={mutation.pending}>Save private reply</button>
        </form>
      </details>
      {canPublish && q.reply && <details open={q.state==="review"}><summary>Prepare public answer</summary>
        <form className="form" onSubmit={event=>submit("draft",event)}>
          <label>Public question<textarea name="question" defaultValue={q.draft?.question ?? ""} minLength={20} maxLength={1000} required /></label>
          <label>Public answer<textarea name="answer" defaultValue={q.draft?.answer ?? ""} minLength={3} maxLength={2000} required /></label>
          <label>Publication scope<select name="scope" defaultValue={q.draft?.scope ?? (q.offer_id ? "offer" : "variant")}>
            {q.offer_id ? <option value="offer">Exact seller offer</option> :
              <><option value="variant">Current variant only</option><option value="all_variants">All variants</option></>}
          </select></label>
          <button className="outline" disabled={mutation.pending}>Save public draft</button>
        </form>
      </details>}
      {canPublish && q.state==="review" && q.draft && <form className="form record" onSubmit={event=>submit("publish",event)}>
        <h4>Review public preview</h4>
        <p>{q.draft.question}</p><p>{q.draft.answer}</p>
        <p>Scope: {q.draft.scope.replaceAll("_"," ")}</p>
        <label><input name="confirmed" type="checkbox" required /> I checked the facts and removed buyer identity, contact details, private specifications, prices and unapproved promises.</label>
        <button className="button" disabled={mutation.pending}>Approve &amp; Publish Q&amp;A</button>
      </form>}
      <div className="actions">
        {canPublish && q.public_visible && <button className="outline" onClick={()=>run("hide")} disabled={mutation.pending}>Hide publication</button>}
        {!q.public_visible && <button className="outline" onClick={()=>run("close")} disabled={mutation.pending}>Close question</button>}
      </div>
    </>}
    {mutation.feedback}
    <button className="outline" onClick={refresh} disabled={mutation.pending}>Reload questions</button>
  </article>;
}

export function SellerQuestions({user,business,canPublish}:{user:string;business:string;canPublish:boolean}) {
  const [state,setState]=useState("");
  const [page,setPage]=useState(0);
  const inbox=useQuery({
    queryKey:["market","product-qa-seller",user,business,state,page],
    queryFn:async()=>{
      const {data,error}=await marketClient!.rpc("product_qa_inbox",{p_business:business,p_state:state || null,p_page:page});
      if(error) throw error;
      return data as Question[];
    },
  });
  return <section aria-label="Seller questions" className="market-stack">
    <h2>Questions</h2>
    <label>Question status<select value={state} onChange={event=>{setState(event.target.value);setPage(0);}}>
      <option value="">All questions</option>
      {Object.entries(states).map(([value,label])=><option value={value} key={value}>{label}</option>)}
    </select></label>
    {inbox.isPending && <p role="status">Loading seller questions</p>}
    {inbox.isError && <button className="outline" onClick={()=>void inbox.refetch()}>Retry seller questions</button>}
    {inbox.data?.length===0 && <p>No questions in this view.</p>}
    {inbox.data?.slice(0,10).map(q=><SellerQuestion key={q.id+":"+q.version} q={q} canPublish={canPublish} refresh={()=>void inbox.refetch()} />)}
    <Pages page={page} next={(inbox.data?.length ?? 0)>10} change={setPage} />
  </section>;
}
