import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { expect,test } from "@playwright/test";
const connected=process.env.VITE_MARKETPLACE_FOUNDATION==="1";
const password=process.env.LOCAIZ_PILOT_PASSWORD;
const product="market-saved-offer-browser";
const offer="30000000-0000-4000-8000-000000000095";

test("public demo keeps offer comparison available without account saves",async({page})=>{
  test.skip(connected,"Public demo build only");
  await page.goto("/#/listing/shop/studio-headphones");
  await page.getByRole("button",{name:"Compare offers",exact:true}).click();
  const comparison=page.getByRole("dialog",{name:"Compare offers"});
  await expect(comparison.getByRole("article")).toHaveCount(2);
  await expect(comparison.getByText("Save offer",{exact:true})).toHaveCount(0);
});

test("@market saved offers keep private snapshots and revalidate changed terms",async({page},info)=>{
  test.skip(!connected || !password,"Requires disposable Supabase CI");
  test.setTimeout(90000);
  function changeFixture(assignment:string){
    execFileSync("docker",["exec","supabase_db_locaiz","psql","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1",
      "-c","update public.sourcing_offers set "+assignment+" where id='"+offer+"' and product_id='"+product+"'"],{stdio:"pipe"});
  }
  async function login(label:string){
    const client=createClient(process.env.VITE_SUPABASE_URL!,process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,{
      auth:{persistSession:false,autoRefreshToken:false},
    });
    const {error}=await client.auth.signInWithPassword({email:label+"@stock.example.com",password:password!});
    expect(error).toBeNull();
    return client;
  }
  await page.goto("/#/listing/shop/"+product+"?item="+product+"&sku=STANDARD&qty=25");
  await page.getByRole("button",{name:"Compare offers",exact:true}).click();
  await page.getByRole("article").filter({hasText:"Online retail"}).getByRole("link",{name:"Sign in to save"}).click();
  const form=page.locator("main form");
  await form.getByLabel("Email").fill("buyer-a@stock.example.com");
  await form.getByLabel("Password").fill(password!);
  await form.getByRole("button",{name:"Sign in",exact:true}).click();
  const review=page.getByRole("region",{name:"Review offer before saving"});
  await expect(review.getByText(/25 requested units/)).toBeVisible();
  await expect(review.getByText(/5,500\.00/)).toBeVisible();

  const [buyer,other,seller]=await Promise.all([login("buyer-a"),login("buyer-b"),login("restock-seller")]);
  const check=()=>buyer.rpc("buying_offer_review",{p_offer:offer});
  const {data:initial}=await check();
  expect(initial).toBeTruthy();
  await expect.poll(async()=>(await buyer.from("buyer_saved_offers").select("id").eq("offer_id",offer)).data).toEqual([]);
  await review.getByRole("button",{name:"Save current offer",exact:true}).click();
  await expect(review.getByText("Offer saved for 25 units.")).toBeVisible();
  const saved=(await buyer.from("buyer_saved_offers").select("id,terms,items_subtotal_minor,saved_at").eq("offer_id",offer).single()).data!;
  expect(saved.items_subtotal_minor).toBe(550000);
  const duplicate=await buyer.rpc("save_buying_offer",{p_offer:offer,p_quantity:25,p_version:initial.version});
  expect(duplicate.data).toMatchObject({state:"existing",id:saved.id});
  for(const account of [other,seller]){
    expect((await account.from("buyer_saved_offers").select("id").eq("id",saved.id)).data).toEqual([]);
    expect((await account.from("buyer_saved_offers").delete().eq("id",saved.id).select("id")).data).toEqual([]);
  }
  const changeQty=await buyer.rpc("save_buying_offer",{p_offer:offer,p_quantity:30,p_version:initial.version});
  expect(changeQty.data).toMatchObject({state:"conflict",quantity:25});
  await review.getByRole("link",{name:"View Saved Offers",exact:true}).click();
  await page.getByRole("button",{name:"Review saved offer",exact:true}).click();
  await expect(page.getByText("No changes to published terms.")).toBeVisible();
  const reviewRequest="**/rest/v1/rpc/buying_offer_review";
  await page.route(reviewRequest,route=>route.abort("failed"));
  await page.getByRole("button",{name:"Recheck offer",exact:true}).click();
  await expect(page.getByText(/Could not recheck this offer/)).toBeVisible({timeout:15000});
  await expect(page.getByRole("link",{name:"Continue enquiry",exact:true})).toHaveCount(0);
  await expect(page.getByText(/5,500\.00/)).toBeVisible();
  await page.unroute(reviewRequest);
  await page.getByRole("button",{name:"Retry recheck",exact:true}).click();
  await expect(page.getByText("No changes to published terms.")).toBeVisible();
  changeFixture("minimum_quantity=50,unit_price_minor=24000,lead_days=10,pickup_id=null");
  const stale=await buyer.rpc("save_buying_offer",{p_offer:offer,p_quantity:30,p_version:initial.version,p_replace:saved.id});
  expect(stale.data).toMatchObject({state:"changed"});
  await page.getByRole("button",{name:"Recheck offer",exact:true}).click();
  await expect(page.getByText("Published terms changed.")).toBeVisible();
  const comparison=page.getByRole("region",{name:"Saved Offer Review"});
  await expect(comparison.getByRole("row").filter({hasText:"Items subtotal"})).toContainText(/5,500\.00.*Unavailable/);
  await expect(comparison.getByRole("row").filter({hasText:"Quantity eligibility"}).getByRole("cell").last()).toContainText("Below MOQ");
  await page.locator("#startup-loader").waitFor({state:"hidden"});
  await page.screenshot({path:info.outputPath("saved-offer-desktop.png"),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const leadRow=comparison.getByRole("row").filter({hasText:"Production lead time"});
  const heading=await leadRow.getByRole("rowheader").boundingBox();
  const row=await leadRow.boundingBox();
  expect(heading!.width).toBeGreaterThanOrEqual(row!.width-1);
  await page.screenshot({path:info.outputPath("saved-offer-mobile.png"),fullPage:true});
  await comparison.getByRole("link",{name:"Ask supplier about 25 units"}).click();
  await expect(page.getByLabel("Quantity",{exact:true})).toHaveValue("25");
  await page.getByLabel("Destination",{exact:true}).fill("Chennai");
  changeFixture("lead_days=14");
  await page.getByRole("button",{name:"Send RFQ",exact:true}).click();
  await expect(page.getByText(/Current offer terms changed/)).toBeVisible();
  await expect(page.getByText(/14 days production lead time/)).toBeVisible();
  await expect(page.getByLabel("Quantity",{exact:true})).toHaveValue("25");
  await page.goto("/#/account/saved-offers");
  changeFixture("expires_at=now()-interval '1 day'");
  await page.getByRole("button",{name:"Review saved offer",exact:true}).click();
  await expect(page.getByText(/Offer unavailable/)).toBeVisible();
  await expect(page.getByText(/5,500\.00/)).toBeVisible();
  await page.getByRole("link",{name:"Compare current offers",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Compare offers"}).getByLabel("Requested quantity")).toHaveValue("25");
  changeFixture("expires_at=null");
  const {data:current}=await check();
  const replacement=await buyer.rpc("save_buying_offer",{p_offer:offer,p_quantity:30,p_version:current.version,p_replace:saved.id});
  expect(replacement.data).toMatchObject({state:"saved",quantity:30});
  const archived=await buyer.from("buyer_saved_offers").select("items_subtotal_minor,replaced_at").eq("id",saved.id).single();
  expect(archived.data?.items_subtotal_minor).toBe(550000);
  expect(archived.data?.replaced_at).toBeTruthy();
  await page.goto("/#/account/saved-offers");
  await expect(page.getByRole("region",{name:"Saved offers list"}).getByText(/Standard.*30 units/)).toBeVisible();
  await page.getByRole("button",{name:"Remove saved offer",exact:true}).click();
  await page.getByRole("button",{name:"Confirm removal",exact:true}).click();
  await expect(page.getByText(/No saved offers yet/)).toBeVisible();
});
