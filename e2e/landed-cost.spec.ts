import { createClient } from "@supabase/supabase-js";
import { expect,test } from "@playwright/test";

const connected=process.env.VITE_MARKETPLACE_FOUNDATION==="1";
const password=process.env.LOCAIZ_PILOT_PASSWORD;
const product="market-delivery-browser";
const offer="30000000-0000-4000-8000-000000000202";
const wholesale="30000000-0000-4000-8000-000000000203";
const supplier="30000000-0000-4000-8000-000000000201";
const destination={country:"IN",city:"Coimbatore",state:"Tamil Nadu",pin:""};
const rate={destination,minimum:20,maximum:40,feeMinor:45000,taxTreatment:"included",otherMinor:0};

test("demo shows destination-specific pending charges across layouts",async({page},info)=>{
  test.skip(connected,"Public demo only");
  await page.goto("/#/listing/shop/studio-headphones");
  await page.getByRole("button",{name:"Compare offers",exact:true}).click();
  const comparison=page.getByRole("dialog",{name:"Compare offers"});
  await comparison.getByLabel("City",{exact:true}).fill("Coimbatore");
  await comparison.getByLabel("State",{exact:true}).fill("Tamil Nadu");
  await comparison.getByRole("button",{name:"Apply delivery location"}).click();
  await expect(comparison.getByText("Delivered total",{exact:true})).toHaveCount(2);
  await expect(comparison.getByText("Delivery quote required for this location")).not.toHaveCount(0);
  await expect(comparison.getByText(/Known subtotal.*Delivery pending/)).not.toHaveCount(0);
  await page.screenshot({path:info.outputPath("landed-cost-demo-desktop.png")});
  await page.setViewportSize({width:390,height:844});
  await expect(comparison).toBeVisible();
  expect(await comparison.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath("landed-cost-demo-mobile.png")});
});

test("@market seller rates, exact enquiry and private delivery snapshots",async({page},info)=>{
  test.skip(!connected || !password,"Requires disposable Supabase CI");
  test.setTimeout(90000);
  async function login(user:string){
    const client=createClient(process.env.VITE_SUPABASE_URL!,process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,{
      auth:{persistSession:false,autoRefreshToken:false},
    });
    expect((await client.auth.signInWithPassword({email:user+"@stock.example.com",password:password!})).error).toBeNull();
    return client;
  }
  const [seller,buyer,other]=await Promise.all([login("restock-seller"),login("buyer-delivery"),login("buyer-b")]);
  const publish=(input:object,previous?:string)=>seller.rpc("manage_offer_delivery",{p_offer:offer,p_input:input,p_previous:previous ?? null});
  const lookup=(location=destination,quantity=25)=>buyer.rpc("offer_delivery_details",{p_offers:[offer,wholesale],p_destination:location,p_quantity:quantity});
  const review=()=>buyer.rpc("buying_offer_delivery_review",{p_offer:offer,p_destination:destination,p_quantity:25});
  const denied=await buyer.rpc("manage_offer_delivery",{p_offer:offer,p_input:rate});
  expect(denied.error?.code).toBe("42501");
  const city=await publish(rate);
  expect(city.error).toBeNull();
  expect((await publish(rate)).error?.message).toContain("already covers");
  const pin={...destination,pin:"641001"};
  const pinRate=await publish({...rate,destination:pin,feeMinor:0});
  expect(pinRate.error).toBeNull();
  expect((await lookup(pin)).data[offer].rate.feeMinor).toBe(0);
  expect((await lookup({...destination,state:"Kerala"})).data[offer].rate).toBeNull();
  expect((await lookup(destination,41)).data[offer].rate).toBeNull();
  expect((await lookup()).data[wholesale]).toEqual({serviceable:true,rate:null});
  expect((await buyer.from("sourcing_offer_delivery_rates").select("id").eq("id",city.data)).data).toEqual([]);
  expect((await seller.from("sourcing_offer_delivery_rates").update({fee_minor:0}).eq("id",city.data)).error?.code).toBe("42501");

  await page.goto("/#/listing/shop/"+product+"?item="+product+"&sku=STANDARD&qty=25");
  await page.getByRole("button",{name:"Compare offers",exact:true}).click();
  const comparison=page.getByRole("dialog",{name:"Compare offers"});
  await comparison.getByLabel("City",{exact:true}).fill(destination.city);
  await comparison.getByLabel("State",{exact:true}).fill(destination.state);
  await comparison.getByRole("button",{name:"Apply delivery location"}).click();
  const retail=comparison.getByRole("article").filter({hasText:"Online retail"});
  const pending=comparison.getByRole("article").filter({hasText:"Wholesale"});
  await expect(retail.getByText(/5,950\.00/)).toBeVisible();
  await expect(pending.getByText(/Known subtotal.*5,200\.00.*Delivery pending/)).toBeVisible();
  const quote=pending.getByRole("link",{name:"Request delivery quote"});
  const quoteHref=await quote.getAttribute("href");
  const context=new URLSearchParams(quoteHref!.split("?")[1]);
  expect(Object.fromEntries(context)).toMatchObject({offer:wholesale,supplier,qty:"25",variant:"STANDARD",city:destination.city,state:destination.state,destination:"IN",deliveryMode:"delivery"});
  await page.screenshot({path:info.outputPath("landed-cost-desktop.png")});
  await page.setViewportSize({width:390,height:844});
  expect(await comparison.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath("landed-cost-mobile.png")});
  await comparison.getByLabel("Delivery method",{exact:true}).selectOption("pickup");
  await expect(retail.getByText(/Collection time and charges/)).toBeVisible();
  await expect(comparison.getByText("Delivered total",{exact:true})).toHaveCount(0);
  await comparison.getByLabel("Delivery method",{exact:true}).selectOption("delivery");
  await retail.getByRole("link",{name:"Sign in to save"}).click();
  const form=page.locator("main form");
  await form.getByLabel("Email").fill("buyer-delivery@stock.example.com");
  await form.getByLabel("Password").fill(password!);
  await form.getByRole("button",{name:"Sign in",exact:true}).click();
  const save=page.getByRole("region",{name:"Review offer before saving"});
  await expect(save.getByText(/5,950\.00/)).toBeVisible();
  await save.getByRole("button",{name:"Save current offer"}).click();
  await expect(save.getByText("Offer saved for 25 units.")).toBeVisible();
  const saved=await buyer.from("buyer_saved_offers").select("id,delivery_terms").eq("offer_id",offer).is("replaced_at",null).single();
  expect(saved.data?.delivery_terms.rate.feeMinor).toBe(45000);
  expect((await other.from("buyer_saved_offers").select("id").eq("id",saved.data!.id)).data).toEqual([]);

  const stale=await review();
  expect(stale.error).toBeNull();
  const revised=await publish({...rate,feeMinor:50000},city.data);
  expect(revised.error).toBeNull();
  const submit=await buyer.rpc("journey_submit_offer",{payload:{
    offer,offerSupplier:supplier,variant:"STANDARD",product,quantity:"25",
    submission:crypto.randomUUID(),deliveryDestination:destination,deliveryMode:"delivery",
    offerVersion:stale.data.version,deliveryVersion:stale.data.deliveryVersion,
  }});
  expect(submit.error?.message).toContain("Current offer terms changed");
  await save.getByRole("link",{name:"View Saved Offers"}).click();
  await page.getByRole("article").filter({hasText:"CI Handmade Cups"}).getByRole("button",{name:"Review saved offer"}).click();
  const recheck=page.getByRole("region",{name:"Saved Offer Review"});
  await expect(recheck.getByText("Published delivery charge changed.")).toBeVisible();
  await expect(recheck.getByText(/5,950\.00/)).toBeVisible();
  await expect(recheck.getByText(/6,000\.00/)).toBeVisible();
  await recheck.getByRole("link",{name:"Continue enquiry"}).click();
  await expect(page.getByLabel("Quantity",{exact:true})).toHaveValue("25");
  await expect(page.getByLabel("Destination",{exact:true})).toHaveValue(/Coimbatore, Tamil Nadu, India/i);
  await expect(page.getByRole("region",{name:"Selected supplier offer"}).getByText(/6,000\.00/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Send RFQ",exact:true})).toBeEnabled();
  const withdrawn=await seller.rpc("manage_offer_delivery",{p_offer:offer,p_input:{},p_previous:revised.data,p_withdraw:true});
  expect(withdrawn.error).toBeNull();
  expect((await lookup()).data[offer].rate).toBeNull();
  await page.getByRole("button",{name:"Send RFQ",exact:true}).click();
  await expect(page.getByText(/Current offer terms changed/)).toBeVisible();
  await expect(page.getByRole("region",{name:"Selected supplier offer"}).getByText("Delivery quote required for this location")).toBeVisible();
  await expect(page.getByLabel("Quantity",{exact:true})).toHaveValue("25");
  await page.getByRole("button",{name:"Send RFQ",exact:true}).click();
  await expect.poll(async()=>{
    const result=await buyer.from("journey_rfqs").select("quantity,variant_id,delivery_preference,delivery_destination")
      .eq("source_offer_id",offer).maybeSingle();
    return result.data;
  }).toMatchObject({quantity:25,variant_id:"STANDARD",delivery_preference:"delivery",
    delivery_destination:{country:"IN",city:"coimbatore",state:"tamil nadu",pin:""}});
});
