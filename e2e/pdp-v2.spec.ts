import { expect, test } from "@playwright/test";

test("PDP keeps the desktop gallery in view while the full details scroll with the page",async({page},info)=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/#/listing/shop/studio-headphones");
  await page.locator("#startup-loader").waitFor({state:"hidden"});
  const main=page.locator("main");
  const title=main.getByRole("heading",{level:1});
  const gallery=main.getByRole("region",{name:"Product images"});
  const details=main.getByRole("region",{name:"Product details",exact:true});
  const cart=main.getByRole("button",{name:"Add to cart",exact:true}).first();
  const compare=details.getByRole("link",{name:"Compare products"});
  await expect(title).toHaveCount(1);
  await expect(title).toHaveText("Studio Wireless Headphones");
  await expect(gallery).toHaveCSS("position","sticky");
  await expect(details).toHaveCSS("overflow-y","visible");
  await gallery.evaluate(element=>scrollBy(0,element.getBoundingClientRect().top+50));
  const galleryTop=await gallery.evaluate(element=>element.getBoundingClientRect().top);
  const detailTop=await details.evaluate(element=>element.getBoundingClientRect().top);
  const pageOffset=await page.evaluate(()=>scrollY);
  await page.mouse.move(1100,465);
  await page.mouse.wheel(0,230);
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(pageOffset);
  await expect.poll(()=>details.evaluate(element=>element.getBoundingClientRect().top)).toBeLessThan(detailTop);
  expect(await gallery.evaluate(element=>element.getBoundingClientRect().top)).toBe(galleryTop);
  await expect(gallery).toBeInViewport({ratio:1});
  await compare.scrollIntoViewIfNeeded();
  await expect(compare).toBeInViewport({ratio:1});
  await expect(main.getByRole("region",{name:"Works With This Product"}).getByRole("link",{name:"Studio Headphone Replacement Pads"})).toBeVisible();
  await expect(main.getByRole("region",{name:"Similar Products"}).getByRole("link",{name:"True Wireless Earbuds"})).toBeVisible();
  const shelf=main.getByRole("region",{name:"Similar Products"});
  expect((await shelf.getByRole("listitem").first().boundingBox())!.width).toBeLessThanOrEqual(300);

  for(const [width,height,label] of [[1440,900,"desktop"],[1024,768,"laptop"],[1024,500,"short"],[768,900,"tablet"],[390,844,"mobile"],[360,780,"small"]] as const){
    await page.setViewportSize({width,height});
    await expect(gallery).toHaveCSS("position",width<900 ? "static" : "sticky");
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await cart.scrollIntoViewIfNeeded();
    await expect(cart).toBeInViewport({ratio:1});
    if(label==="short"){
      await gallery.evaluate(element=>scrollBy(0,element.getBoundingClientRect().top+24));
      await expect(gallery).toBeInViewport({ratio:1});
      await expect(gallery.getByRole("button",{name:"Next gallery image"})).toBeInViewport({ratio:1});
    }
    if(label==="desktop"||label==="short"||label==="mobile"){
      await page.screenshot({path:info.outputPath("pdp-v2-"+label+".png")});
    }
    await compare.scrollIntoViewIfNeeded();
    await expect(compare).toBeInViewport({ratio:1});
  }
});

test("PDP detail shortcuts focus and scroll to open content on desktop and mobile",async({page})=>{
  await page.goto("/#/listing/shop/studio-headphones");
  const details=page.getByRole("region",{name:"Product details",exact:true});
  const shortcuts=page.getByRole("navigation",{name:"Product detail sections"});
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:844});
    for(const [label,heading] of [["Description","Description"],["Specifications","Product specifications"]]){
      await shortcuts.getByRole("button",{name:label,exact:true}).focus();
      await page.keyboard.press("Enter");
      const target=details.getByRole("heading",{name:heading,exact:true});
      await expect(target).toBeFocused();
      await expect(target).toBeInViewport();
    }
  }
  await page.getByRole("heading",{name:"Where & how to buy"}).scrollIntoViewIfNeeded();
  await expect(page.getByRole("heading",{name:"Where & how to buy"})).toBeInViewport();
});


test("PDP recovers a sold-out variant without changing selection automatically",async({page})=>{
  await page.goto("/#/listing/shop/globe-lamp");
  await page.getByLabel("Variant",{exact:true}).selectOption("gift");
  await expect(page.getByText("Out of demo stock",{exact:false})).toBeVisible();
  await expect(page.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeDisabled();
  await page.getByRole("button",{name:"Choose Standard"}).click();
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("standard");
  await expect(page.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeEnabled();
  await page.getByRole("button",{name:"Save to wishlist"}).click();
  await expect(page.getByRole("button",{name:"Remove from wishlist",exact:true})).toBeVisible();
});
