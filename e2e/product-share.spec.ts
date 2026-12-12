import { expect, test } from "@playwright/test";

const headphones = "/#/listing/shop/studio-headphones";
const giftHash = "#/listing/shop/studio-headphones?item=studio-headphones&sku=gift";
const standardHash = "#/listing/shop/studio-headphones?item=studio-headphones&sku=standard";

test("clipboard sends only the selected SKU and a signed-out receiver sees current demo details", async ({page,browser},info)=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async (url:string)=>{document.documentElement.dataset.copiedVariant=url;},
    }});
  });
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/?outerToken=private"+giftHash+"&qty=3&city=Chennai&postalCode=600001&customNotes=private&boxOffer=private&restocked=1");
  const main=page.getByRole("main");
  const variant=main.getByLabel("Variant",{exact:true});
  const button=main.getByRole("button",{name:"Copy link",exact:true});
  await expect(variant).toHaveValue("gift");
  await main.getByRole("button",{name:"Add to cart",exact:true}).first().click();
  await button.focus();
  await button.press("Enter");
  await expect(main.getByText("Link copied — Gift packaging")).toBeVisible();
  const url=await page.locator("html").getAttribute("data-copied-variant");
  expect(url).toBe(new URL("/"+giftHash,page.url()).href);
  await page.screenshot({path:info.outputPath("share-variant-desktop.png")});
  await variant.selectOption("standard");
  await button.click();
  await expect(main.getByText("Link copied — Standard")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-copied-variant",new URL("/"+standardHash,page.url()).href);

  const receiver=await browser.newContext();
  try {
    const received=await receiver.newPage();
    await received.goto(url!);
    await expect(received.getByLabel("Variant",{exact:true})).toHaveValue("gift");
    await expect(received.getByLabel("Quantity",{exact:true})).toHaveValue("1");
    await expect(received.getByRole("heading",{name:"₹5,149",exact:true})).toBeVisible();
    await expect(received.getByText(/SKU studio-headphones-gift.*5 in demo stock/)).toBeVisible();
    const media=received.getByRole("region",{name:"Product images"});
    const giftImage=await media.getByRole("img",{name:"Studio Wireless Headphones",exact:true}).getAttribute("src");
    await received.reload();
    await expect(received.getByLabel("Variant",{exact:true})).toHaveValue("gift");
    await received.goto(new URL("/#/account/cart",url!).href);
    await expect(received.getByText(/cart is empty/i)).toBeVisible();
    await received.goto(new URL("/"+standardHash,url!).href);
    const receiveSelect=received.getByLabel("Variant",{exact:true});
    await receiveSelect.evaluate(node=>node.setAttribute("data-mounted","yes"));
    await received.evaluate(hash=>window.location.hash=hash,giftHash);
    await expect(receiveSelect).toHaveValue("gift");
    await expect(receiveSelect).toHaveAttribute("data-mounted","yes");
    await expect(media.getByRole("img",{name:"Studio Wireless Headphones",exact:true})).toHaveAttribute("src",giftImage!);
    await received.goBack();
    await expect(receiveSelect).toHaveValue("standard");
    await expect(received.getByRole("heading",{name:"₹4,999",exact:true})).toBeVisible();
    await received.goForward();
    await expect(receiveSelect).toHaveValue("gift");
  } finally {
    await receiver.close();
  }
});

test("mobile uses native Share, cancels silently, and recovers from a share or clipboard failure", async ({page},info)=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"canShare",{value:()=>true,configurable:true});
    Object.defineProperty(navigator,"share",{configurable:true,value:async (payload:ShareData)=>{
      const data=document.documentElement.dataset;
      if(data.shareOutcome==="cancel") throw new DOMException("Dismissed","AbortError");
      if(data.shareOutcome==="fail") throw new DOMException("Unavailable","NotAllowedError");
      data.nativeVariant=JSON.stringify(payload);
    }});
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async ()=>{throw new DOMException("Denied","NotAllowedError");},
    }});
  });
  await page.goto("/"+giftHash);
  await page.getByRole("button",{name:"Switch to dark theme"}).click();
  await page.setViewportSize({width:390,height:844});
  const share=page.getByRole("button",{name:"Share",exact:true});
  await share.click();
  const html=page.locator("html");
  const payload=JSON.parse((await html.getAttribute("data-native-variant"))!);
  expect(payload).toEqual({
    title:"Studio Wireless Headphones — Gift packaging | LOCAIZ",
    url:new URL("/"+giftHash,page.url()).href,
  });
  await page.screenshot({path:info.outputPath("share-variant-mobile.png")});
  await html.evaluate(node=>node.dataset.shareOutcome="cancel");
  await share.click();
  const manual=page.getByRole("textbox",{name:"Product variant link"});
  await expect(manual).toHaveCount(0);
  await expect(page.getByText(/Sharing is unavailable/)).toHaveCount(0);
  await html.evaluate(node=>node.dataset.shareOutcome="fail");
  await share.click();
  await expect(manual).toBeFocused();
  await expect(manual).toHaveValue(payload.url);
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole("button",{name:"Copy link",exact:true}).click();
  await expect(page.getByText("Clipboard is unavailable. Copy the link below.")).toBeVisible();
  await expect(manual).toHaveValue(payload.url);
});

test("missing and sold-out share links never switch variants automatically", async ({page})=>{
  await page.goto(headphones+"?item=studio-headphones&sku=removed");
  const unavailable=page.getByRole("region",{name:"Shared variant unavailable"});
  await expect(unavailable).toBeVisible();
  await expect(page.getByRole("button",{name:"Add to cart",exact:true})).toHaveCount(0);
  await unavailable.getByRole("link",{name:"Gift packaging",exact:true}).click();
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("gift");
  await page.goto("/#/listing/shop/globe-lamp?item=globe-lamp&sku=gift");
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("gift");
  await expect(page.getByText(/sku globe-lamp-gift.*out of demo stock/i)).toBeVisible();
  await expect(page.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeDisabled();
  await expect(page.getByRole("button",{name:"Notify me when back · Demo"})).toBeVisible();
  await page.getByRole("button",{name:"Choose Standard",exact:true}).click();
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("standard");
  await page.goto("/#/listing/shop/no-longer-listed?item=no-longer-listed&sku=gift");
  await expect(page.getByRole("heading",{name:"Product unavailable"})).toBeVisible();
});

test("@market an exact-SKU share link displays the latest published offer response",async({page,browser})=>{
  test.skip(process.env.VITE_MARKETPLACE_FOUNDATION!=="1","Disposable Supabase required");
  const product="market-restock-browser";
  const sku="GIFT";
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async (url:string)=>{document.documentElement.dataset.copiedVariant=url;},
    }});
  });
  await page.goto("/#/listing/shop/"+product+"?item="+product+"&sku="+sku+"&qty=4&offer=old");
  await expect(page.getByText(/1,250\.00 per unit/)).toBeVisible();
  await page.getByRole("button",{name:"Copy link",exact:true}).click();
  const link=await page.locator("html").getAttribute("data-copied-variant");
  expect(new URL(link!).hash).toBe("#/listing/shop/"+product+"?item="+product+"&sku="+sku);
  const recipient=await browser.newPage();
  try {
    // Simulate a newly published offer in the recipient's response without editing other tests' fixture.
    await recipient.route(url=>url.pathname.endsWith("/sourcing_offers") &&
      url.searchParams.get("product_id")==="eq."+product &&
      url.searchParams.get("variant_id")==="eq."+sku,async route=>{
      const response=await route.fetch();
      const offers=await response.json() as {unit_price_minor:number}[];
      await route.fulfill({response,json:offers.map(offer=>({...offer,unit_price_minor:137500}))});
    });
    await recipient.goto(link!);
    await expect(recipient.getByLabel("Variant",{exact:true})).toHaveValue(sku);
    await expect(recipient.getByText(/1,375\.00 per unit/)).toBeVisible();
  } finally {
    await recipient.close();
  }
});
