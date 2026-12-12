import { expect, test } from "@playwright/test";

test("lamp variants compare on desktop and select without purchasing",async({page},info)=>{
  await page.goto("/#/listing/shop/globe-lamp?item=globe-lamp&sku=gift");
  const variant=page.getByLabel("Variant",{exact:true});
  await expect(variant).toHaveValue("gift");
  const trigger=page.getByRole("button",{name:"Compare variants",exact:true});
  await trigger.click();
  const dialog=page.getByRole("dialog",{name:"Compare variants"});
  await expect(dialog.getByText("Gift packaging costs ₹150 more",{exact:true})).toBeVisible();
  await expect(dialog.getByText("10 in demo stock",{exact:true})).toBeVisible();
  await expect(dialog.getByText("Out of demo stock",{exact:true})).toBeVisible();
  await expect(dialog.getByRole("columnheader",{name:/Gift packaging.*Currently selected/})).toBeVisible();
  await page.screenshot({path:info.outputPath("variant-comparison-desktop.png")});
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(variant).toHaveValue("gift");
  await trigger.click();
  await dialog.getByRole("button",{name:"Choose this variant: Standard",exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(variant).toHaveValue("standard");
  await expect(variant).toBeFocused();
  await expect(page.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeEnabled();
  await expect(page.getByRole("region",{name:"Added to cart",exact:true})).toHaveCount(0);
});

test("comparison fits 390px, then restores the exact sold-out variant",async({page},info)=>{
  await page.goto("/#/listing/shop/globe-lamp");
  await page.getByRole("button",{name:"Switch to dark theme"}).click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Compare variants",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Compare variants"});
  expect(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("variant-comparison-mobile.png")});
  await dialog.getByRole("button",{name:"Choose this variant: Gift packaging",exact:true}).click();
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("gift");
  await expect(page.getByRole("button",{name:"Add to cart",exact:true}).first()).toBeDisabled();
});

test("headphone comparison uses variant prices and retains gallery state on close",async({page})=>{
  await page.goto("/#/listing/shop/studio-headphones");
  await page.getByRole("button",{name:"Next gallery image"}).click();
  const trigger=page.getByRole("button",{name:"Compare variants",exact:true});
  await trigger.click();
  const dialog=page.getByRole("dialog",{name:"Compare variants"});
  await expect(dialog.getByText("₹4,999",{exact:true})).toBeVisible();
  await expect(dialog.getByText("₹5,149",{exact:true})).toBeVisible();
  await dialog.getByRole("button",{name:"Close",exact:true}).click();
  await expect(page.getByText("2 / 2 images",{exact:true})).toBeVisible();
  await expect(trigger).toBeFocused();
});
