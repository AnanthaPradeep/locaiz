import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

const headphones = "/#/listing/shop/studio-headphones";
const reviewProduct = "market-pdp-review-fixture";
const reviewLink = "/#/listing/shop/" + reviewProduct + "?item=" + reviewProduct + "&sku=GIFT&qty=2";

for (const theme of ["light","dark"]) {
  test(`cart confirmation keeps the exact variant and fits responsive layouts in ${theme}`,async({page},info)=>{
    test.setTimeout(120_000);
    await page.goto(headphones);
    if (theme==="dark") await page.getByRole("button",{name:"Switch to dark theme"}).click();
    await expect(page.getByRole("button", { name: /Demo rating.*4\.5 out of 5/ })).toBeVisible();
    const buy=page.getByRole("button",{name:"Add to cart",exact:true}).first();
    const panel=page.getByRole("region",{name:"Added to cart",exact:true});
    const variant=page.getByLabel("Variant",{exact:true});
    const quantity=page.getByLabel("Quantity",{exact:true});
    await buy.click();
    await panel.getByRole("button",{name:"Continue shopping"}).click();
    await expect(buy).toBeFocused();
    await variant.selectOption("gift");
    await quantity.fill("2");
    await buy.click();
    await expect(panel.getByText("Gift packaging", {exact:false})).toBeVisible();
    await expect(panel.getByText("Added quantity 2 · ₹5,149 per unit",{exact:true})).toBeVisible();
    await expect(panel.getByRole("img",{name:"Studio Wireless Headphones"})).toHaveAttribute("src",/hero\.webp$/);
    await expect(panel.getByText("₹10,298",{exact:true})).toBeVisible();
    await expect(panel.getByText("₹15,297",{exact:true})).toBeVisible();
    const viewCart=panel.getByRole("link",{name:"View cart"});
    for(const [width,height] of [[1440,900],[1024,768],[1024,500],[900,650],[768,900],[390,844],[360,780]]){
      await page.setViewportSize({width,height});
      await viewCart.scrollIntoViewIfNeeded();
      await expect(viewCart).toBeInViewport({ratio:1});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await expect(variant).toHaveValue("gift");
      await expect(quantity).toHaveValue("2");
      if ((width===1024 && height===500)||width===390||width===1440){
        await page.screenshot({path:info.outputPath(`pdp-v4-cart-${theme}-${width}x${height}.png`)});
      }
    }
    await panel.getByRole("button",{name:"Continue shopping"}).click();
    await expect(panel).toHaveCount(0);
    await expect(buy).toBeFocused();
    await expect(variant).toHaveValue("gift");
    await buy.click();
    await variant.selectOption("standard");
    await expect(panel).toHaveCount(0);
    await page.getByRole("button",{name:"Save to wishlist",exact:true}).click();
    await page.getByRole("link",{name:"View cart",exact:true}).click();
    await expect(page).toHaveURL(/#\/account\/cart$/);
    await expect(page.getByRole("heading",{name:"Your cart",exact:true})).toBeVisible();
    await expect(page.getByText(/Gift packaging ·/)).toBeVisible();
    await expect(page.getByText(/Standard ·/)).toBeVisible();
    await expect(page.getByRole("heading",{name:"Total ₹25,595",exact:true})).toBeVisible();
  });
}

test("only the demo headphones show a labelled rating preview and sample reviews", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(headphones + "?item=studio-headphones&sku=gift&qty=2");
  const rating = page.getByRole("button", { name: "Demo rating · 4.5 out of 5 · 4 sample reviews" });
  await expect(rating.locator("svg")).toHaveCount(10);
  await expect(rating.getByText("4.5", { exact: true })).toBeVisible();
  await expect(rating.getByText("(4)", { exact: true })).toBeVisible();
  await expect(rating).not.toContainText("out of 5");
  const score = await rating.locator(".pdp-rating-score").boundingBox();
  const count = await rating.locator(".pdp-rating-count").boundingBox();
  expect(score && count && count.y >= score.y + score.height).toBeTruthy();
  await rating.press("Enter");
  const reviews = page.getByRole("region", { name: "Demo ratings & reviews" });
  await expect(reviews.getByRole("heading", { name: "Demo ratings & reviews" })).toBeFocused();
  const summary = reviews.getByRole("group", { name: "Demo rating · 4.5 out of 5 · 4 sample reviews" });
  await expect(summary.getByText("(4)", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Variant", { exact: true })).toHaveValue("gift");
  await expect(page.getByLabel("Quantity", { exact: true })).toHaveValue("2");
  await expect(reviews.getByRole("list", { name: "Rating breakdown" }).getByRole("listitem")).toHaveCount(5);
  await expect(reviews.getByRole("article")).toHaveCount(2);
  await reviews.getByRole("button", { name: "View more sample reviews" }).click();
  await expect(reviews.getByRole("article")).toHaveCount(4);
  await expect(reviews.getByText("Verified purchase", { exact: true })).toHaveCount(0);
  const filter = reviews.getByLabel("Filter sample reviews");
  await filter.selectOption("4");
  await expect(reviews.getByRole("group", { name: "4 out of 5 · Sample review", exact: true })).toHaveCount(2);
  await filter.selectOption("1");
  await expect(reviews.getByText("No sample reviews for this rating.")).toBeVisible();
  await expect(page.locator('section[aria-labelledby="pdp-demo-reviews"] + *').getByText("Questions & answers", { exact: true })).toBeVisible();

  await page.goto("/#/listing/shop/globe-lamp");
  await expect(page.getByText("No verified product reviews yet", { exact: true })).toBeVisible();
  await expect(reviews).toHaveCount(0);
});

test("stock limits never display an add confirmation for unavailable quantities",async({page})=>{
  await page.goto(headphones+"?item=studio-headphones&sku=gift");
  const quantity=page.getByLabel("Quantity",{exact:true});
  const buy=page.getByRole("button",{name:"Add to cart",exact:true}).first();
  const panel=page.getByRole("region",{name:"Added to cart",exact:true});
  await quantity.fill("6");
  await expect(buy).toBeDisabled();
  await expect(page.getByText("Only 5 more units can be added.")).toBeVisible();
  await expect(panel).toHaveCount(0);
  await quantity.fill("5");
  await buy.click();
  await expect(panel.getByText(/Added quantity 5/)).toBeVisible();
  await panel.getByRole("button",{name:"Continue shopping"}).click();
  await expect(quantity).toBeFocused();
  await expect(panel).toHaveCount(0);
  await expect(buy).toBeDisabled();
  await page.goto("/#/listing/shop/globe-lamp?item=globe-lamp&sku=gift");
  await expect(buy).toBeDisabled();
  await expect(page.getByRole("button",{name:"Notify me when back · Demo"})).toBeVisible();
  await expect(panel).toHaveCount(0);
});

test("@market published reviews aggregate across suppliers, filter, page and react to moderation",async({page},info)=>{
  const password=process.env.LOCAIZ_PILOT_PASSWORD;
  test.skip(process.env.VITE_MARKETPLACE_FOUNDATION!=="1" || !password,"Disposable Supabase required");
  await page.goto(reviewLink);
  const rating=page.getByRole("button",{name:"3.7 out of 5 · 16 verified product reviews",exact:true});
  await expect(rating).toBeVisible();
  await expect(rating.getByText("3.7", { exact: true })).toBeVisible();
  await expect(rating.getByText("(16)", { exact: true })).toBeVisible();
  const reviews=page.getByRole("region",{name:"Verified reviews"});
  await rating.press("Enter");
  await expect(reviews.getByRole("heading",{name:"Verified reviews",exact:true})).toBeFocused();
  await expect(page).toHaveURL(/sku=GIFT&qty=2$/);
  await expect(page.getByLabel("Variant",{exact:true})).toHaveValue("GIFT");
  await expect(page.getByRole("link",{name:"Start product enquiry"})).toHaveAttribute("href",/variant=GIFT/);
  await expect(page.getByRole("button",{name:"Add to cart",exact:true})).toHaveCount(0);
  await expect(reviews.getByRole("list",{name:"Rating breakdown"}).getByRole("listitem")).toHaveText([
    "5 stars1 (6%)","4 stars12 (75%)","3 stars1 (6%)","2 stars1 (6%)","1 star1 (6%)",
  ]);
  await expect(reviews.getByRole("article")).toHaveCount(10);
  const filter=reviews.getByLabel("Filter reviews");
  await filter.selectOption("4");
  await expect(reviews.getByRole("heading",{name:"4 out of 5",exact:true})).toHaveCount(10);
  await expect(reviews.getByText("Showing 10 of 12 matching reviews")).toBeVisible();
  await reviews.getByRole("button",{name:"View more reviews"}).click();
  await expect(reviews.getByRole("article")).toHaveCount(12);
  const bodies=await reviews.locator(".journey-message").allTextContents();
  expect(new Set(bodies).size).toBe(12);
  await expect(reviews.getByText("Purchased variant · Gift packaging",{exact:true})).toHaveCount(12);
  await expect(rating).toBeAttached();
  await filter.selectOption("1");
  await expect(reviews.getByRole("article")).toHaveCount(1);
  await expect(reviews.getByText(/Purchased variant/)).toHaveCount(0);
  await expect(reviews.getByText(/Private fixture destination|fixture supplier review/)).toHaveCount(0);
  await filter.selectOption("");
  await expect(reviews.getByText("Showing 10 of 16 matching reviews")).toBeVisible();
  await page.screenshot({path:info.outputPath("pdp-v4-reviews-desktop.png")});
  await page.setViewportSize({width:390,height:844});
  await reviews.getByRole("heading",{name:"Verified reviews",exact:true}).scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("pdp-v4-reviews-mobile.png")});

  const operator=createClient(process.env.VITE_SUPABASE_URL!,process.env.VITE_SUPABASE_PUBLISHABLE_KEY!,{
    auth:{autoRefreshToken:false,persistSession:false},
  });
  const {error:authError}=await operator.auth.signInWithPassword({email:"seller-c@stock.example.com",password:password!});
  if (authError) throw authError;
  const {data:published,error:reviewError}=await operator.from("market_public_reviews")
    .select("id").eq("product_id",reviewProduct).eq("rating",5).single();
  if (reviewError) throw reviewError;
  const moderate=async (state:string)=>{
    const {error}=await operator.rpc("market_review_action",{command:"moderate",payload:{
      id:published.id,state,reason:"PDP review fixture visibility check",
    }});
    if (error) throw error;
  };
  await moderate("hidden");
  try {
    await page.reload();
    await expect(page.getByRole("button",{name:"3.6 out of 5 · 15 verified product reviews",exact:true})).toBeVisible();
    await filter.selectOption("5");
    await expect(reviews.getByText("No verified 5-star reviews yet")).toBeVisible();
    await reviews.getByRole("button",{name:"Clear rating filter"}).click();
    await expect(filter).toHaveValue("");
    await expect(reviews.getByText("PDP fixture product review 13",{exact:true})).toHaveCount(0);
  } finally {
    await moderate("published");
  }
});
