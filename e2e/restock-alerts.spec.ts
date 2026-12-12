import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

const connected = process.env.VITE_MARKETPLACE_FOUNDATION === "1";
const password = process.env.LOCAIZ_PILOT_PASSWORD;
const product = "market-restock-browser";
const lamp = "/#/listing/shop/" + product + "?item=" + product + "&sku=GIFT";

test("Demo restock simulation persists separately and opens the exact variant on mobile", async ({page},info)=>{
  test.skip(connected, "Public demo build");
  await page.setViewportSize({width:390,height:844});
  await page.goto("/#/listing/shop/globe-lamp?item=globe-lamp&sku=gift");
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("gift");
  await page.getByRole("button",{name:"Notify me when back · Demo"}).click();
  await expect(page.getByText("Demo alert saved for Gift packaging")).toBeVisible();
  await page.screenshot({path:info.outputPath("restock-mobile.png"),fullPage:true});
  await page.getByRole("button",{name:"Simulate Gift restock (0 to 5)"}).click();
  await page.getByRole("link",{name:"View demo notification"}).click();
  await page.reload();
  const alerts = page.getByRole("region",{name:"Demo Restock Alerts"});
  await expect(alerts.getByText("Gift packaging was restocked in the simulation.")).toHaveCount(1);
  await alerts.getByRole("link",{name:"View product"}).click();
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("gift");
  await expect(page.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("@market exact-variant restock is durable, concurrent-safe, and account isolated", async ({page,browser},info)=>{
  test.skip(!connected || !password, "Disposable Supabase required");
  test.setTimeout(90000);
  async function actor(label:string) {
    const client=createClient(process.env.VITE_SUPABASE_URL!,process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,{
      auth:{persistSession:false,autoRefreshToken:false},
    });
    const {error}=await client.auth.signInWithPassword({email:label+"@stock.example.com",password:password!});
    if(error) throw error;
    return client;
  }
  const [buyer, other, seller] = await Promise.all([actor("buyer-a"),actor("buyer-b"),actor("restock-seller")]);
  const args={p_product:product,p_variant:"GIFT"};
  async function inventory(sku:string, quantity:number) {
    const {error}=await seller.rpc("market_action",{action_name:"inventory",payload:{business:"30000000-0000-4000-8000-000000000089",target:product,sku,quantity}});
    if(error) throw error;
  }
  const rows = () => buyer.from("market_restock_subscriptions").select("id,status,variant_id").eq("product_id",product);
  // Use the real supplier inventory action, then open the copied link in a fresh signed-out context.
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async (url:string)=>{document.documentElement.dataset.copiedVariant=url;},
    }});
  });
  await inventory("GIFT",5);
  await page.goto(lamp+"&qty=4&customNotes=private&postalCode=600001");
  await expect(page.getByText("Gift packaging is available.",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Copy link",exact:true}).click();
  const url=await page.locator("html").getAttribute("data-copied-variant");
  expect(url).toBe(new URL(lamp,page.url()).href);
  await inventory("GIFT",0);
  const receiver=await browser.newContext();
  try {
    const received=await receiver.newPage();
    await received.goto(url!);
    await expect(received.getByLabel("Variant",{exact:true})).toHaveValue("GIFT");
    await expect(received.getByText("Gift packaging is out of stock.",{exact:true})).toBeVisible();
    await expect(received.getByRole("link",{name:"Sign in to save alert"})).toBeVisible();
    await expect(received.getByRole("button",{name:"Add to cart",exact:true})).toHaveCount(0);
    await expect(received.getByRole("link",{name:"Standard",exact:true})).toBeVisible();
    await received.getByLabel("Variant",{exact:true}).selectOption("UNKNOWN");
    await expect(received.getByText("Stock availability is not confirmed. Ask the supplier.")).toBeVisible();
    await received.goto(url!.replace("sku=GIFT","sku=REMOVED"));
    const missing=received.getByRole("region",{name:"Shared variant unavailable"});
    await expect(missing).toBeVisible();
    await expect(received.getByRole("link",{name:"Start product enquiry"})).toHaveCount(0);
    await missing.getByRole("link",{name:"Gift packaging",exact:true}).click();
    await expect(received.getByLabel("Variant",{exact:true})).toHaveValue("GIFT");
  } finally {
    await receiver.close();
  }
  await page.goto(url!);
  await page.reload();
  await expect(page.getByText("Gift packaging is out of stock.",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Sign in to save alert"}).click();
  await page.getByLabel("Email").fill("buyer-a@stock.example.com");
  await page.getByLabel("Password").fill(password!);
  await page.locator("main form").getByRole("button",{name:"Sign in",exact:true}).click();
  await page.getByRole("link",{name:"Return to product"}).click();
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("GIFT");
  await page.getByRole("button",{name:"Compare variants",exact:true}).click();
  const comparison=page.getByRole("dialog",{name:"Compare variants"});
  await expect(comparison.getByLabel("Comparison variant 1",{exact:true})).toHaveValue("GIFT");
  await comparison.getByLabel("Comparison variant 2",{exact:true}).selectOption("STANDARD");
  await expect(comparison.getByText("Same price",{exact:true})).toBeVisible();
  await expect(comparison.getByText("Out of stock",{exact:true})).toHaveCount(2);
  await expect(comparison.getByText("Natural",{exact:true})).toBeVisible();
  await expect(comparison.getByRole("link",{name:"Ask supplier about Gift packaging"})).toHaveAttribute("href",/variant=GIFT/);
  await comparison.getByLabel("Comparison variant 2",{exact:true}).selectOption("UNKNOWN");
  await expect(comparison.getByText("Availability not confirmed",{exact:true})).toBeVisible();
  await comparison.getByLabel("Comparison variant 2",{exact:true}).selectOption("QUOTE");
  await expect(comparison.getByText("Multiple offers available",{exact:true})).toBeVisible();
  await expect(comparison.getByText("Prices not directly comparable",{exact:true})).toBeVisible();
  await comparison.getByRole("button",{name:"Choose this variant: Gift packaging",exact:true}).click();
  await expect(page.getByLabel("Variant",{exact:true})).toBeFocused();
  await expect(page.getByRole("link",{name:"Start product enquiry"})).toHaveAttribute("href",/variant=GIFT/);
  await expect(page.getByRole("heading",{name:"Where & how to buy"})).toBeAttached();
  await expect(page.getByRole("region",{name:"Product details",exact:true}).getByRole("heading",{name:"Where & how to buy"})).toHaveCount(0);
  const navigation=page.getByRole("navigation",{name:"Product detail sections"});
  await navigation.getByRole("button",{name:"Description",exact:true}).click();
  await expect(page.getByText(/End of supplier description/)).toBeVisible();
  await navigation.getByRole("button",{name:"Specifications",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Product specifications"})).toBeFocused();
  await expect(page.getByText("Natural",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Notify me when back",exact:true}).click();
  await expect(page.getByText("Alert saved for Gift packaging")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Alert saved for Gift packaging")).toBeVisible();
  await page.screenshot({path:info.outputPath("restock-desktop.png"),fullPage:true});
  const attempts=await Promise.all([buyer.rpc("subscribe_variant_restock",args),buyer.rpc("subscribe_variant_restock",args)]);
  expect(attempts.map(result=>result.data)).toEqual(["active","active"]);
  const active=(await rows()).data!;
  expect(active).toHaveLength(1);
  expect((await other.from("market_restock_subscriptions").select("id").eq("id",active[0].id)).data).toEqual([]);
  expect((await seller.from("market_restock_subscriptions").select("id").eq("id",active[0].id)).data).toEqual([]);
  expect((await other.rpc("manage_variant_restock",{p_id:active[0].id,p_action:"cancel"})).error).toBeNull();
  expect((await buyer.from("market_inventory").select("quantity").eq("product_id",product)).data).toEqual([]);
  await inventory("STANDARD",10);
  expect((await rows()).data?.[0].status).toBe("active");
  expect((await other.rpc("subscribe_variant_restock",args)).data).toBe("active");
  const context = page.context();
  await page.close();
  await Promise.all([inventory("GIFT",5),inventory("GIFT",5)]);
  expect((await rows()).data).toEqual([{...active[0],status:"notified"}]);
  expect((await other.from("market_restock_subscriptions").select("status").eq("product_id",product)).data).toEqual([{status:"notified"}]);
  await inventory("GIFT",0);
  const reopened=await context.newPage();
  await reopened.goto("/#/account/notifications");
  const history=reopened.getByRole("region",{name:"Restock Alerts",exact:true});
  await expect(history.getByText("Gift packaging was back in stock at the time of this alert.")).toHaveCount(1);
  await history.getByRole("link",{name:"View product"}).click();
  await expect(reopened.getByLabel("Variant",{exact:true})).toHaveValue("GIFT");
  await expect(reopened.getByText("Gift packaging is currently out of stock again.")).toBeVisible();
  await reopened.getByRole("button",{name:"Notify me when back",exact:true}).click();
  await reopened.getByRole("button",{name:"Cancel alert",exact:true}).click();
  await expect(reopened.getByText("Restock alert cancelled.")).toBeVisible();
  await inventory("GIFT",5);
  expect((await rows()).data?.filter(row=>row.status==="notified")).toHaveLength(1);
  for (const variant of ["UNKNOWN","QUOTE"]) {
    await reopened.getByLabel("Variant",{exact:true}).selectOption(variant);
    await expect(reopened.getByText("Stock availability is not confirmed. Ask the supplier.")).toBeVisible();
    await expect(reopened.getByRole("button",{name:"Notify me when back",exact:true})).toHaveCount(0);
  }
});
