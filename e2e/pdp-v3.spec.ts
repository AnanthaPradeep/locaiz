import { expect, test, type Locator } from "@playwright/test";

async function expectUnclipped(action:Locator) {
  await action.evaluate(node => node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  await expect(action).toBeInViewport({ratio:1});
  expect(await action.evaluate(node=>{
    const button=node.getBoundingClientRect();
    for(let parent=node.parentElement;parent && parent!==document.body;parent=parent.parentElement){
      const {overflowX,overflowY}=getComputedStyle(parent);
      const boundary=parent.getBoundingClientRect();
      if(/^(hidden|clip|auto|scroll)$/.test(overflowY) &&
        (button.top<boundary.top-1 || button.bottom>boundary.bottom+1)) return false;
      if(/^(hidden|clip|auto|scroll)$/.test(overflowX) &&
        (button.left<boundary.left-1 || button.right>boundary.right+1)) return false;
    }
    return button.width>0 && button.height>=44;
  })).toBe(true);
}

for (const theme of ["light","dark"] as const) {
  test("PDP V3 responsive layout in " + theme, async ({page},info)=>{
    await page.goto("/#/listing/shop/studio-headphones");
    if (theme==="dark") await page.getByRole("button",{name:"Switch to dark theme"}).click();
    const main=page.locator("main");
    const gallery=main.getByRole("region",{name:"Product images"});
    const details=main.getByRole("region",{name:"Product details",exact:true});
    await expect(main.getByRole("heading",{level:1})).toHaveCount(1);
    await expect(main.getByText("Form & Frequency",{exact:true}).first()).toBeVisible();
    await main.getByLabel("Variant",{exact:true}).selectOption("gift");
    await main.getByLabel("Quantity",{exact:true}).fill("2");
    const cart=main.getByRole("button",{name:"Add to cart",exact:true}).first();
    await main.getByRole("button",{name:"Save to wishlist",exact:true}).click();
    for (const [width,height] of [[1440,900],[1024,768],[1024,500],[900,650],
      [768,900],[390,844],[360,780],[1440,1000]] as const) {
      await page.setViewportSize({width,height});
      await page.evaluate(()=>scrollTo(0,0));
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await expect(gallery).toHaveCSS("position",width>=900 ? "sticky" : "static");
      await expect(details).toHaveCSS("overflow-y","visible");
      await expect(main.getByLabel("Variant",{exact:true})).toHaveValue("gift");
      await expect(main.getByLabel("Quantity",{exact:true})).toHaveValue("2");
      await expect(cart).toBeEnabled();
      await expectUnclipped(cart);
      await expectUnclipped(main.getByRole("button",{name:"Remove from wishlist",exact:true}));
      await expectUnclipped(main.getByRole("button",{name:/^(Share|Copy link)$/}));
      if(width<=390) expect(await cart.evaluate(node=>Math.abs(node.getBoundingClientRect().width-node.parentElement!.getBoundingClientRect().width)<2)).toBe(true);
      await cart.scrollIntoViewIfNeeded();
      await page.locator("#startup-loader").waitFor({state:"hidden"});
      await page.screenshot({path:info.outputPath("pdp-v3-"+theme+"-"+width+"x"+height+".png")});
    }
    await cart.click();
    await expect(main.getByRole("region",{name:"Added to cart",exact:true})).toBeVisible();
    await main.getByRole("link",{name:"View cart"}).click();
    await expect(page).toHaveURL(/#\/account\/cart$/);
    await expect(main.getByRole("heading",{name:"Your cart",exact:true})).toBeVisible();
    await expect(main.getByText(/Gift packaging ·/)).toBeVisible();
  });
}

test("PDP gallery navigation, enlarged image, and delivery disclosure stay accessible",async({page})=>{
  await page.goto("/#/listing/shop/studio-headphones");
  const gallery=page.getByRole("button",{name:"Enlarge product image"});
  await gallery.focus();
  await gallery.press("ArrowRight");
  await expect(page.getByText("2 / 2 images",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Photo 2",exact:true})).toHaveAttribute("aria-pressed","true");
  await gallery.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gallery).toBeFocused();
  const nav=page.getByRole("navigation",{name:"Product detail sections"});
  await nav.getByRole("button",{name:"Delivery & pickup",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Delivery & pickup",exact:true})).toBeFocused();
  await page.getByText("View delivery terms",{exact:true}).click();
  await expect(page.getByText("Awaiting confirmed dispatch and transit terms")).toBeVisible();
  await expect(page.getByRole("region",{name:"Buying options"}).getByRole("link",{name:/Check Nearby Stock/})).toBeVisible();
});

test("short and mobile PDPs keep quote-only sourcing reachable",async({page})=>{
  await page.setViewportSize({width:1024,height:500});
  await page.goto("/#/listing/shop/cnc-router");
  const quote=page.getByRole("link",{name:"Request quotation",exact:true});
  await expectUnclipped(quote);
  await page.setViewportSize({width:390,height:844});
  await expectUnclipped(quote);
  await quote.click();
  await expect(page).toHaveURL(/#\/connect\?.*kind=Manufacturing/);
});
