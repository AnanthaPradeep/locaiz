import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

const connected=process.env.VITE_MARKETPLACE_FOUNDATION==="1";
const password=process.env.LOCAIZ_PILOT_PASSWORD;
const product="market-restock-browser";
const retailer="30000000-0000-4000-8000-000000000089";
const baseOffer="30000000-0000-4000-8000-000000000091";

test("demo exact-variant offers preserve requested quantity and offer identity",async({page},info)=>{
  test.skip(connected,"Requires the public demo build");
  await page.goto("/#/listing/shop/studio-headphones");
  await page.getByRole("button",{name:"Compare offers",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Compare offers",exact:true});
  const requested=dialog.getByLabel("Requested quantity");
  await requested.fill("5");
  await expect(dialog.getByText("MOQ not met",{exact:true})).toBeVisible();
  await expect(dialog.getByText(/Shipping quote pending/)).toHaveCount(2);
  await expect(dialog.getByText(/Prices not directly comparable/)).toBeVisible();
  await expect(dialog.getByRole("link",{name:"Check nearby stock for this variant"})).toHaveAttribute("href",/qty=5|quantity=5/);
  const bulk=dialog.getByRole("article").filter({hasText:"Wholesale"});
  await expect(bulk.getByRole("link",{name:"Ask supplier"})).toHaveAttribute("href",/qty=5/);
  await page.screenshot({path:info.outputPath("offer-comparison-desktop.png")});
  await bulk.getByRole("link",{name:"Ask supplier"}).click();
  await expect(page.getByLabel("Quantity",{exact:true})).toHaveValue("5");
  expect(new URL(page.url().split("#")[1],"https://example.test").searchParams.get("sku")).toBe("standard");
  await page.goBack();
  await page.getByLabel("Variant",{exact:true}).selectOption("gift");
  await expect(page.getByRole("button",{name:"Compare offers",exact:true})).toHaveCount(0);
});

test("offer comparison fits narrow screens and closes with focus restored",async({page},info)=>{
  test.skip(connected,"Requires the public demo build");
  await page.goto("/#/listing/shop/studio-headphones");
  const trigger=page.getByRole("button",{name:"Compare offers",exact:true});
  await trigger.click();
  const dialog=page.getByRole("dialog",{name:"Compare offers",exact:true});
  for(const width of [320,360,390,430,768,1024,1440]){
    await page.setViewportSize({width,height:844});
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(width===390) await page.screenshot({path:info.outputPath("offer-comparison-mobile.png")});
  }
  await dialog.getByLabel("Requested quantity").fill("2.5");
  await expect(dialog.getByText("Enter a whole quantity from 1 to 1,000,000.")).toBeVisible();
  await expect(dialog.getByRole("link",{name:"Ask supplier"})).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("@market selected offer enquiry validates exact SKU and retains quantity",async({page})=>{
  test.skip(!connected || !password,"Requires disposable Supabase");
  await page.goto("/#/account/sign-in");
  const form=page.locator("main form");
  await form.getByLabel("Email").fill("buyer-a@stock.example.com");
  await form.getByLabel("Password").fill(password!);
  await form.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(page.getByRole("button",{name:"Sign out"})).toBeVisible();
  await page.goto("/#/listing/shop/"+product+"?item="+product+"&sku=BULK&qty=25&destination=IN");
  await page.getByRole("button",{name:"Compare offers",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Compare offers",exact:true});
  await expect(dialog.getByRole("article")).toHaveCount(3);
  await expect(dialog.getByRole("checkbox")).toHaveCount(4);
  const online=dialog.getByRole("article").filter({hasText:"Online retail"});
  const bulk=dialog.getByRole("article").filter({hasText:"Wholesale"});
  await expect(online.getByText(/5,125\.00/)).toBeVisible();
  await expect(bulk.getByText("MOQ not met",{exact:true})).toBeVisible();
  await dialog.getByLabel("Requested quantity").fill("50");
  await expect(online.getByText(/9,500\.00/)).toBeVisible();
  await dialog.getByLabel("Requested quantity").fill("25");
  await online.getByRole("link",{name:"Ask supplier"}).click();
  const offer=page.getByRole("region",{name:"Selected supplier offer",exact:true});
  await expect(offer.getByText(/Online retail.*SKU BULK/)).toBeVisible();
  await expect(page.getByLabel("Quantity",{exact:true})).toHaveValue("25");
  await expect(page.getByLabel("Destination",{exact:true})).toHaveValue("IN");
  await page.getByRole("button",{name:"Send RFQ",exact:true}).click();
  await expect(page).toHaveURL(/rfq=/);
  const id=new URL(page.url().split("#")[1],"https://example.test").searchParams.get("rfq");
  const client=createClient(process.env.VITE_SUPABASE_URL!,process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const login=await client.auth.signInWithPassword({email:"buyer-a@stock.example.com",password:password!});
  expect(login.error).toBeNull();
  const saved=await client.from("journey_rfqs").select("source_offer_id,quantity,product_id,variant_id").eq("id",id).single();
  expect(saved.data).toEqual({source_offer_id:baseOffer,quantity:25,product_id:product,variant_id:"BULK"});
  for(const extra of [{variant:"GIFT"},{offer:"30000000-0000-4000-8000-000000000099"},{offerSupplier:"30000000-0000-4000-8000-000000000010"}]){
    const result=await client.rpc("journey_submit_offer",{payload:{
      offer:baseOffer,offerSupplier:retailer,product,variant:"BULK",quantity:25,unit:"units",...extra,
    }});
    expect(result.error?.message).toContain("offer has changed");
  }
  await page.goto("/#/account/journey?supplier="+retailer+"&product="+product+"&variant=GIFT&offer="+baseOffer+"&qty=25&new=1");
  await expect(page.getByRole("alert").filter({hasText:"This offer has changed or is unavailable."})).toBeVisible();
});
