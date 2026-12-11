import { expect, test } from "@playwright/test";

test("PDP aligns desktop panels and adapts scrolling to short and mobile screens",async({page},info)=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/#/listing/shop/studio-headphones");
  const main=page.locator("main");
  const title=main.getByRole("heading",{level:1});
  const details=main.getByRole("region",{name:"Product details",exact:true});
  await expect(title).toHaveCount(1);
  await expect(title).toHaveText("Studio Wireless Headphones");
  await expect(page.locator(".pdp-layout")).toHaveAttribute("data-scroll-mode","details");
  const gallery=main.getByRole("button",{name:"Enlarge product image"});
  const before=await gallery.boundingBox();
  await details.focus();
  await details.press("PageDown");
  await expect.poll(()=>details.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
  expect(await gallery.boundingBox()).toEqual(before);
  await expect(details).toHaveCSS("scrollbar-width", "none");
  await details.press("End");
  await expect.poll(()=>details.evaluate(element=>
    element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1);
  await expect(details.getByRole("link",{name:"Compare products"})).toBeInViewport();
  await details.evaluate((element)=>element.scrollTop=0);
  await details.blur();
  await expect(main.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeVisible();
  await expect(main.getByRole("region",{name:"Works With This Product"}).getByRole("link",{name:"Studio Headphone Replacement Pads"})).toBeVisible();
  await expect(main.getByRole("region",{name:"Similar Products"}).getByRole("link",{name:"True Wireless Earbuds"})).toBeVisible();
  const shelf = main.getByRole("region",{name:"Similar Products"});
  expect((await shelf.getByRole("listitem").first().boundingBox())!.width).toBeLessThanOrEqual(300);
  for(const [width,height,label] of [[1440,900,"desktop"],[1024,768,"laptop"],[1024,500,"short"],[768,900,"tablet"],[390,844,"mobile"],[360,780,"small"]] as const){
    await page.setViewportSize({width,height});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(width<900) await expect(page.locator(".pdp-layout")).toHaveAttribute("data-scroll-mode","page");
    if(label==="short") {
      await expect(page.locator(".pdp-layout")).toHaveAttribute("data-scroll-mode","column");
      const media=main.getByRole("region",{name:"Product images"});
      const information=main.getByRole("region",{name:"Buying and product details"});
      const initialInformationScroll=await information.evaluate(element=>element.scrollTop);
      await media.hover();
      await page.mouse.wheel(0,100);
      await expect.poll(()=>media.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
      expect(await information.evaluate(element=>element.scrollTop)).toBe(initialInformationScroll);
      const mediaScroll=await media.evaluate(element=>element.scrollTop);
      await expect(media).toHaveCSS("scrollbar-width","none");
      await expect(information).toHaveCSS("scrollbar-width","none");
      const cart=main.getByRole("button",{name:"Add to cart",exact:true}).first();
      await cart.scrollIntoViewIfNeeded();
      await expect(cart).toBeInViewport({ratio:1});
      await main.getByRole("button",{name:"Specifications",exact:true}).click();
      await expect(details.getByRole("heading",{name:"Product specifications",exact:true})).toBeFocused();
      await expect(details.getByRole("heading",{name:"Product specifications",exact:true})).toBeInViewport();
      expect(await media.evaluate(element=>element.scrollTop)).toBe(mediaScroll);
      const compare=details.getByRole("link",{name:"Compare products"});
      await compare.scrollIntoViewIfNeeded();
      await expect(compare).toBeInViewport({ratio:1});
    }
    if(label==="desktop"||label==="short"||label==="mobile"){
      await page.evaluate(()=>scrollTo(0,0));
      await page.screenshot({path:info.outputPath("pdp-v2-"+label+".png")});
    }
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole("button",{name:"Switch to dark theme"}).click();
  await expect(title).toBeVisible();
  await expect(details).toBeVisible();
});

test("PDP detail shortcuts work with wheel scrolling and without moving the desktop page", async ({page}) => {
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/#/listing/shop/studio-headphones");
  const layout = page.locator(".pdp-layout");
  const details = page.getByRole("region",{name:"Product details",exact:true});
  const shortcuts = page.getByRole("navigation",{name:"Product detail sections"});
  for (const [label, heading] of [["Description","Description"],["Specifications","Product specifications"]]) {
    await details.evaluate(element=>element.scrollTop=0);
    await shortcuts.getByRole("button",{name:label,exact:true}).focus();
    const pageOffset = await page.evaluate(()=>scrollY);
    await page.keyboard.press("Enter");
    const target = details.getByRole("heading",{name:heading,exact:true});
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
    expect(await page.evaluate(()=>scrollY)).toBe(pageOffset);
  }
  await details.evaluate(element=>element.scrollTop=0);
  await details.hover();
  await page.mouse.wheel(0, 100);
  await expect.poll(()=>details.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
  await page.setViewportSize({width:390,height:844});
  await expect(layout).toHaveAttribute("data-scroll-mode","page");
  await shortcuts.getByRole("button",{name:"Description",exact:true}).click();
  await expect(details.getByRole("heading",{name:"Description",exact:true})).toBeInViewport();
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
