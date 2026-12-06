import { expect, test } from "@playwright/test";

for (const theme of ["light","dark"] as const) {
  test("PDP V3 responsive layout in " + theme, async ({page},info)=>{
    await page.goto("/#/listing/shop/studio-headphones");
    if (theme==="dark") await page.getByRole("button",{name:"Switch to dark theme"}).click();
    const main=page.locator("main");
    const layout=main.locator(".pdp-layout");
    await expect(main.getByRole("heading",{level:1})).toHaveCount(1);
    await expect(main.getByText("Form & Frequency",{exact:true}).first()).toBeVisible();
    for (const [width,height] of [[1440,900],[1024,768],[1024,500],[768,900],[390,844],[360,780]]) {
      await page.setViewportSize({width,height});
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await expect(layout).toHaveAttribute("data-bounded",width<768 ? "false" : "true");
      await expect(main.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeEnabled();
      await page.evaluate(()=>scrollTo(0,0));
      await page.locator("#startup-loader").waitFor({state:"hidden"});
      await page.screenshot({path:info.outputPath("pdp-v3-"+theme+"-"+width+"x"+height+".png")});
    }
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
