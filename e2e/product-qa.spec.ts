import {createClient} from "@supabase/supabase-js";
import {expect,test} from "@playwright/test";
import {execFileSync} from "node:child_process";

const connected=process.env.VITE_MARKETPLACE_FOUNDATION==="1";
const password=process.env.LOCAIZ_PILOT_PASSWORD;
const product="market-qa-browser";
const business="30000000-0000-4000-8000-000000000201";
const offer="30000000-0000-4000-8000-000000000211";
const listing="/#/listing/shop/"+product+"?sku=STANDARD&qty=25";
const question="Does the basket height include the handle? My email is private@example.org.";
const answer="The listed outer height includes the top of the handle.";
const publicQuestion="Is the handle included in the Standard basket height?";

test("demo Q&A has reachable, searchable variant examples",async({page},info)=>{
  test.skip(connected,"Demo only");
  for(const [width,height] of [[1440,900],[1024,768],[1024,500],[768,900],[390,844],[360,780]]){
    await page.setViewportSize({width,height});
    await page.goto("/#/listing/shop/studio-headphones");
    const summary=page.locator("summary#pdp-questions");
    const panel=page.getByRole("region",{name:"Questions & answers"});
    expect(await panel.evaluate(node=>node===node.closest("main")?.lastElementChild)).toBe(true);
    await expect(panel.getByLabel("Search questions")).toBeHidden();
    await summary.click();
    await expect(panel.getByLabel("Search questions")).toBeVisible();
    await summary.press("Space");
    await expect(panel.getByLabel("Search questions")).toBeHidden();
    await page.getByRole("button",{name:"Questions about this variant?"}).click();
    await expect(summary).toBeFocused();
    await expect(panel.getByText(/Demo Q&A/)).toBeVisible();
    await panel.getByLabel("Search questions").fill("included");
    await expect(panel.getByRole("article")).toHaveCount(1);
    await summary.press("Enter");
    await expect(panel.getByLabel("Search questions")).toBeHidden();
    await summary.press("Enter");
    await expect(panel.getByLabel("Search questions")).toHaveValue("included");
    await panel.getByLabel("Search questions").fill("no-result");
    await expect(panel.getByText("No questions match your search.")).toBeVisible();
    await panel.getByLabel("Search questions").clear();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(width===1440 || width===390) await page.screenshot({path:info.outputPath("product-qa-demo-"+width+".png")});
    await summary.click();
    await expect(panel.getByLabel("Search questions")).toBeHidden();
  }
});

test("@market private product questions require explicit scoped publication",async({page,browser},info)=>{
  test.skip(!connected || !password,"Disposable Supabase CI only");
  test.setTimeout(90000);
  const client=()=>createClient(process.env.VITE_SUPABASE_URL!,process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  async function account(label:string){
    const db=client();
    expect((await db.auth.signInWithPassword({email:label+"@stock.example.com",password:password!})).error).toBeNull();
    return db;
  }
  async function signIn(target:typeof page,label:string){
    const form=target.locator("main form");
    await form.getByLabel("Email").fill(label+"@stock.example.com");
    await form.getByLabel("Password").fill(password!);
    await form.getByRole("button",{name:"Sign in",exact:true}).click();
  }
  const [buyer,seller,other]=await Promise.all([account("buyer-delivery"),account("restock-seller"),account("buyer-b")]);
  const guest=client();
  const ask=(id:string,text:string,variant="STANDARD",selectedOffer:string|null=null)=>buyer.rpc("product_qa_action",{
    p_action:"ask",p_id:id,p_payload:{product,variant,business,offer:selectedOffer,topic:"measurements",question:text},
  });
  const update=(id:string,action:string,payload:object)=>seller.rpc("product_qa_action",{p_action:action,p_id:id,p_payload:payload});
  const published=(variant="STANDARD")=>guest.rpc("read_product_qa",{p_product:product,p_variant:variant,p_search:"",p_topic:"",p_page:0});
  expect((await guest.rpc("product_qa_action",{p_action:"ask",p_id:crypto.randomUUID(),p_payload:{}})).error).toBeTruthy();
  expect((await ask(crypto.randomUUID(),"Too short")).error).toBeTruthy();
  expect((await ask(crypto.randomUUID(),question,"GIFT",offer)).error).toBeTruthy();

  await page.goto(listing);
  const footerQa=page.getByRole("region",{name:"Questions & answers"});
  await expect(page.getByRole("heading",{name:"Verified reviews"})).toBeAttached();
  expect(await footerQa.evaluate(node=>node===node.closest("main")?.lastElementChild)).toBe(true);
  await expect(footerQa.getByLabel("Search questions")).toBeHidden();
  await page.getByRole("button",{name:"Questions about this variant?"}).click();
  await page.getByRole("link",{name:"Sign in to ask a question"}).click();
  await signIn(page,"buyer-delivery");
  await page.getByRole("link",{name:"Return to product questions"}).click();
  await page.getByRole("button",{name:"Questions about this variant?"}).click();
  const panel=page.getByRole("region",{name:"Questions & answers"});
  await panel.getByText("Ask a question",{exact:true}).click();
  await panel.getByLabel("Send question to").selectOption(offer);
  await panel.getByLabel("Your question").fill(question);
  await panel.getByRole("button",{name:"Send question to seller"}).click();
  await expect(panel.getByText("Your question was sent for review. It is private.")).toBeVisible();
  const saved=await buyer.from("market_product_questions").select("id,state").eq("product_id",product).eq("question",question).single();
  expect(saved.error).toBeNull();
  const id=saved.data!.id;
  expect((await ask(id,question,"STANDARD",offer)).data).toBe(id);
  expect((await published()).data).toEqual([]);
  expect((await guest.from("market_product_questions").select("id")).error).toBeTruthy();
  expect((await other.from("market_product_questions").select("id").eq("id",id)).data).toEqual([]);
  expect((await buyer.from("market_product_questions").select("draft").eq("id",id)).error).toBeTruthy();
  expect((await other.rpc("product_qa_action",{p_action:"reply",p_id:id,p_payload:{version:0,answer}})).error?.code).toBe("42501");
  expect((await other.rpc("product_qa_inbox",{p_business:business,p_state:null,p_page:0})).data).toEqual([]);

  const studio=await browser.newPage({baseURL:page.url().split("/#")[0],viewport:{width:390,height:844}});
  await studio.goto("/#/business/studio?view=questions&business="+business);
  await signIn(studio,"restock-seller");
  const inbox=studio.getByRole("region",{name:"Seller questions"});
  const card=inbox.getByRole("article").filter({hasText:question});
  await card.getByText("Reply privately",{exact:true}).click();
  await card.getByLabel("Private reply").fill(answer);
  await card.getByRole("button",{name:"Save private reply"}).click();
  await expect(card.getByText(/Replied privately/)).toBeVisible();
  expect((await buyer.from("market_product_questions").select("reply").eq("id",id).single()).data?.reply).toBe(answer);
  expect((await published()).data).toEqual([]);
  expect((await update(id,"draft",{version:1,scope:"all_variants",question:publicQuestion,answer})).error).toBeTruthy();
  expect((await update(id,"draft",{version:1,scope:"offer",question,answer})).error).toBeTruthy();
  await card.getByText("Prepare public answer",{exact:true}).click();
  await card.getByLabel("Public question",{exact:true}).fill(publicQuestion);
  await card.getByLabel("Public answer",{exact:true}).fill(answer);
  await card.getByRole("button",{name:"Save public draft"}).click();
  await expect(card.getByRole("heading",{name:"Review public preview"})).toBeVisible();
  expect((await published()).data).toEqual([]);
  expect((await update(id,"publish",{version:1,confirmed:true})).error?.message).toContain("changed");
  expect((await update(id,"publish",{version:2})).error).toBeTruthy();
  await card.getByRole("checkbox").check();
  await card.getByRole("button",{name:"Approve & Publish Q&A"}).click();
  await expect(card.getByText(/Published/)).toBeVisible();
  const publicRows=await published();
  expect(publicRows.data).toHaveLength(1);
  expect(publicRows.data[0]).toMatchObject({question:publicQuestion,answer,scope:"offer",offer_id:offer,source:"Delivery Browser Maker"});
  expect(publicRows.data[0].answered_at).toBeTruthy();
  expect(JSON.stringify(publicRows.data)).not.toContain("private@example.org");
  expect(publicRows.data[0]).not.toHaveProperty("buyer_id");

  for(const [variant,scope] of [["STANDARD","all_variants"],["GIFT","variant"]]){
    const extra=crypto.randomUUID();
    expect((await ask(extra,"What material is used for the "+variant+" basket?",variant)).error).toBeNull();
    expect((await update(extra,"reply",{version:0,answer:"The product uses natural fibre."})).error).toBeNull();
    expect((await update(extra,"draft",{version:1,scope,question:"What is the published material for "+variant+"?",answer:"Natural fibre."})).error).toBeNull();
    expect((await update(extra,"publish",{version:2,confirmed:true})).error).toBeNull();
  }
  await page.goto(listing);
  await page.reload();
  await page.getByRole("button",{name:"Questions about this variant?"}).click();
  await expect(panel.getByText(publicQuestion,{exact:true})).toBeVisible();
  await expect(panel.getByText(/Answered by seller · Delivery Browser Maker/)).toBeVisible();
  await expect(panel.getByText(/All variants/)).toBeVisible();
  await panel.getByLabel("Filter by topic").selectOption("measurements");
  await panel.getByLabel("Search questions").fill("handle");
  // The published list and private inbox deliberately have different visibility.
  await expect(panel.getByText(publicQuestion,{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("product-qa-connected-1440.png")});
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Questions about this variant?"}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("product-qa-connected-390.png")});
  await page.getByLabel("Variant",{exact:true}).selectOption("GIFT");
  await expect(panel.getByText("What is the published material for GIFT?")).toBeVisible();
  await expect(panel.getByText(publicQuestion,{exact:true})).toHaveCount(0);
  await page.getByLabel("Variant",{exact:true}).selectOption("STANDARD");
  const enquiry=panel.getByRole("article").filter({has:page.getByRole("heading",{name:question,exact:true})})
    .getByRole("link",{name:"Continue as enquiry"});
  const link=await enquiry.getAttribute("href");
  expect(Object.fromEntries(new URLSearchParams(link!.split("?")[1]))).toMatchObject({offer,supplier:business,variant:"STANDARD",qty:"25"});
  expect(link).not.toContain("private%40example.org");
  await enquiry.click();
  await expect(page.getByRole("button",{name:"Send RFQ",exact:true})).toBeVisible();
  expect((await buyer.from("journey_rfqs").select("id").eq("source_offer_id",offer)).data).toEqual([]);

  expect((await update(id,"hide",{version:3})).error).toBeNull();
  expect((await published()).data).toHaveLength(1);
  execFileSync("docker",["exec","supabase_db_locaiz","psql","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1",
    "-c","update public.sourcing_products set publication_state='draft' where id='market-qa-browser'"],{stdio:"pipe"});
  expect((await published()).data).toEqual([]);
  expect((await buyer.from("market_product_questions").select("id").eq("id",id)).data).toEqual([{id}]);
  await studio.close();
});
