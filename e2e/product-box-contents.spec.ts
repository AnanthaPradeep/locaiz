import {execFileSync} from "node:child_process";
import {createClient} from "@supabase/supabase-js";
import {expect,test} from "@playwright/test";
import {emptyPackage,type PackageContents,type PackageRow} from "../src/product-box-contents";

const connected=process.env.VITE_MARKETPLACE_FOUNDATION==="1";
const password=process.env.LOCAIZ_PILOT_PASSWORD;
const product="market-package-browser";
const business="30000000-0000-4000-8000-000000000201";
const offer="30000000-0000-4000-8000-000000000221";
const wholesale="30000000-0000-4000-8000-000000000222";
const row=(id:string,name:string,quantity=1):PackageRow=>({id,name,quantity,unit:"piece",note:""});
const href="/#/listing/shop/"+product+"?sku=STANDARD";
const make=(items:PackageRow[]):PackageContents=>({...emptyPackage(),included:{status:"items",items},required:{status:"none",items:[]}});

test("demo box contents follow USB-C Hub SKU on desktop and mobile",async({page},info)=>{
  test.skip(connected,"Public demo only");
  for(const [width,height] of [[1440,900],[1024,768],[1024,500],[768,900],[390,844],[360,780]]){
    await page.setViewportSize({width,height});
    await page.goto("/#/listing/shop/usb-c-hub");
    await page.getByLabel("Variant",{exact:true}).selectOption("standard");
    const region=page.getByRole("region",{name:"In the Box & What You Need"});
    await page.getByRole("button",{name:"View full contents"}).click();
    await expect(region.getByRole("heading",{level:2})).toBeFocused();
    await expect(region.getByText(/Illustrative example/)).toBeVisible();
    await expect(region.getByText(/HDMI cable/)).toHaveCount(0);
    await page.getByLabel("Variant",{exact:true}).selectOption("desk-kit");
    await page.getByRole("button",{name:"View full contents"}).click();
    await expect(region.getByText(/HDMI cable/)).toBeVisible();
    await expect(region.getByText("Not included",{exact:false})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(width===1440 || width===390) await page.screenshot({path:info.outputPath("box-contents-demo-"+width+".png")});
  }
});

test("@market seller publishes SKU packages with exact-offer precedence and private drafts",async({page,browser},info)=>{
  test.skip(!connected || !password,"Disposable Supabase CI only");
  test.setTimeout(90000);
  const api=()=>createClient(process.env.VITE_SUPABASE_URL!,process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  async function account(label:string){
    const db=api();
    expect((await db.auth.signInWithPassword({email:label+"@stock.example.com",password:password!})).error).toBeNull();
    return db;
  }
  async function signIn(target:typeof page,label:string){
    const form=target.locator("main form");
    await form.getByLabel("Email").fill(label+"@stock.example.com");
    await form.getByLabel("Password").fill(password!);
    await form.getByRole("button",{name:"Sign in",exact:true}).click();
  }
  const [seller,other]=await Promise.all([account("restock-seller"),account("buyer-b")]);
  const guest=api();
  const write=(action:string,version:number,contents:PackageContents|null=null,variant="STANDARD",selection:string|null=null)=>
    seller.rpc("product_package_action",{p_action:action,p_product:product,p_variant:variant,p_offer:selection,p_business:business,
      p_version:version,p_contents:contents,p_ack:true});
  const read=(variant="STANDARD",selection:string|null=null)=>guest.rpc("read_product_package",{p_product:product,p_variant:variant,p_offer:selection});
  const draft=make([row("hub","USB-C hub")]);
  const wrong={...draft,required:{status:"items" as const,items:[row("duplicate"," USB-C hub ")]}};
  expect((await write("save",0,wrong)).error).toBeTruthy();
  expect((await other.rpc("product_package_action",{p_action:"read",p_product:product,p_variant:"STANDARD",p_offer:null,p_business:business})).error?.code).toBe("42501");
  expect((await guest.rpc("product_package_action",{p_action:"read",p_product:product,p_variant:"STANDARD",p_offer:null,p_business:business})).error).toBeTruthy();
  expect((await write("save",0,draft,"DESK",offer)).error?.code).toBe("42501");
  expect((await write("save",0,draft)).error).toBeNull();
  expect((await read()).data).toBeNull();

  const studio=await browser.newPage({baseURL:"http://127.0.0.1:4173",viewport:{width:390,height:844}});
  await studio.goto("/#/business/studio?business="+business);
  await signIn(studio,"restock-seller");
  const editor=studio.getByRole("article").filter({has:studio.getByRole("heading",{name:"CI USB-C Hub",exact:true})});
  const standard=editor.locator("details").filter({has:studio.getByText("In the box · Standard",{exact:true})});
  await standard.getByText("In the box · Standard",{exact:true}).click();
  await standard.getByText("Review saved package draft",{exact:true}).click();
  await standard.getByLabel(/I confirm some package details/).check();
  await standard.getByRole("button",{name:"Publish package",exact:true}).click();
  await expect(standard.getByText("Package published.",{exact:true})).toBeVisible();
  await studio.close();
  expect((await read()).data.contents.included.items).toHaveLength(1);
  expect((await write("save",1,draft)).error?.message).toContain("Package changed");
  expect((await write("save",2,make([row("new","Private replacement")]))).error).toBeNull();
  expect((await read()).data.contents.included.items[0].name).toBe("USB-C hub");

  const desk=make([row("hub","USB-C hub"),row("hdmi","HDMI cable")]);
  desk.required={status:"items",items:[{...row("charger","Compatible charger"),accessory:{
    product:"market-package-charger",variant:"STD",evidence:"Confirmed for this desk kit",
  }}]};
  expect((await write("save",0,desk,"DESK")).error).toBeNull();
  expect((await write("publish",1,null,"DESK")).error).toBeNull();
  const bundle=make([row("hub","USB-C hub"),row("case","Cable organiser")]);
  expect((await write("save",0,bundle,"STANDARD",offer)).error).toBeNull();
  expect((await read("STANDARD",offer)).data.offer).toBeNull();
  expect((await write("publish",1,null,"STANDARD",offer)).error).toBeNull();
  expect((await read("STANDARD",wholesale)).data.offer).toBeNull();

  await page.goto(href);
  const region=page.getByRole("region",{name:"In the Box & What You Need"});
  await page.getByRole("button",{name:"View full contents"}).click();
  await expect(region.getByText(/Standard SKU contents/)).toBeVisible();
  await expect(region.getByText("Cable organiser",{exact:false})).toHaveCount(0);
  await page.getByLabel("Offer for package contents").selectOption(offer);
  await expect(region.getByText("Bundle supplied by Delivery Browser Maker")).toBeVisible();
  await expect(region.getByText(/Cable organiser/)).toBeVisible();
  await page.getByRole("button",{name:"View full contents"}).click();
  await page.screenshot({path:info.outputPath("box-contents-connected-1440.png")});
  await region.getByRole("button",{name:"Ask what’s included"}).click();
  await expect(page.locator("summary#pdp-questions")).toBeFocused();
  await page.getByRole("link",{name:"Sign in to ask a question"}).click();
  await signIn(page,"buyer-delivery");
  await page.getByRole("link",{name:"Return to product questions"}).click();
  await expect(page.getByLabel("Question topic")).toHaveValue("box");
  await expect(page.getByLabel("Send question to")).toHaveValue(offer);
  await expect(page.getByLabel("Your question")).toBeEmpty();
  await page.getByLabel("Variant",{exact:true}).selectOption("DESK");
  await expect(region.getByText(/HDMI cable/)).toBeVisible();
  await expect(region.getByText(/Cable organiser/)).toHaveCount(0);
  await expect(region.getByRole("link",{name:"View Compatible charger"})).toHaveAttribute("href",/market-package-charger.*sku=STD/);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"View full contents"}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("box-contents-connected-390.png")});
  await page.getByLabel("Variant",{exact:true}).selectOption("BARE");
  await expect(region.getByText("Box contents not confirmed",{exact:true})).toBeVisible();

  expect((await write("withdraw",2,null,"STANDARD",offer)).error).toBeNull();
  expect((await read("STANDARD",offer)).data.offer).toBeNull();
  const sql=(statement:string)=>execFileSync("docker",["exec","supabase_db_locaiz","psql","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-c",statement],{stdio:"pipe"});
  sql("update public.sourcing_products set publication_state='draft' where id='market-package-charger'");
  expect((await read("DESK")).data.contents.required.items[0]).not.toHaveProperty("accessory");
  sql("update public.sourcing_products set publication_state='draft' where id='market-package-browser'");
  expect((await read()).data).toBeNull();
});
