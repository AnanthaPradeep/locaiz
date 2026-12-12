import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"]) {
  test(`PLP cards fit responsive results in ${theme}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.goto("/#/shop");
    if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
    const grid = page.locator(".catalogue-results .product-grid");
    await expect(grid.locator(".plp-card")).toHaveCount(12);
    for (const [width, height] of [[1440,900], [1280,800], [1024,768], [900,650], [768,900], [430,932], [390,844], [360,780], [320,700]]) {
      await page.setViewportSize({ width, height });
      await expect(grid.locator(".pdp-review-stars svg").first()).toBeVisible();
      if (width <= 430) await expect.poll(() => page.locator(".catalogue-toolbar").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await expect.poll(() => grid.evaluate(node => {
        if (document.documentElement.scrollWidth > window.innerWidth) return false;
        const rows = new Map<number, number>();
        for (const card of node.querySelectorAll(".plp-card")) {
          const bounds = card.getBoundingClientRect();
          const action = card.querySelector(".plp-primary")!.getBoundingClientRect();
          const row = Math.round(bounds.top);
          const bottom = rows.get(row) ?? action.bottom;
          rows.set(row, bottom);
          if (action.height < 44 || action.left < bounds.left || action.right > bounds.right || Math.abs(bottom - action.bottom) > 1) return false;
        }
        return true;
      })).toBe(true);
      if ([1440, 768, 390].includes(width)) {
        await grid.locator(".plp-card").first().evaluate(node => node.scrollIntoView({ block: "start", behavior: "instant" }));
        await page.screenshot({ path: info.outputPath(`plp-v2-${theme}-${width}-grid.png`) });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "List view" }).click();
    await expect(grid).toHaveClass(/product-list/);
    await grid.locator(".plp-card").first().evaluate(node => node.scrollIntoView({ block: "start", behavior: "instant" }));
    await page.screenshot({ path: info.outputPath(`plp-v2-${theme}-1440-list.png`) });
  });
}

test("PLP previews exact variants and passes them to Quick View, reviews and nearby stock", async ({ page }) => {
  await page.goto("/#/shop?q=Studio%20Wireless%20Headphones");
  const card = page.locator(".catalogue-results .plp-card").filter({ has: page.getByRole("link", { name: "Studio Wireless Headphones", exact: true }) });
  await expect(card.getByText("From ₹4,999", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Gift packaging" }).click();
  await expect(card.getByText("₹5,149", { exact: true })).toBeVisible();
  await expect(card.getByText("5 in demo stock")).toBeVisible();
  await expect(card.locator("img")).toHaveAttribute("src", /hero\.webp$/);
  await expect(card.getByRole("link", { name: "Check Nearby Stock" })).toHaveAttribute("href", /stock-new\?product=studio-headphones&variant=Gift\+packaging/);
  await card.getByRole("button", { name: "Quick view Studio Wireless Headphones" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Variant")).toHaveValue("gift");
  await expect(dialog.getByText(/₹5,149.*5 in demo stock/)).toBeVisible();
  await page.keyboard.press("Escape");
  await card.getByRole("button", { name: "Add to Cart", exact: true }).click();
  await expect(card.getByRole("status")).toContainText("Gift packaging");
  const rating = card.getByRole("link", { name: "Rated 4.5 out of 5 based on 4 sample reviews" });
  await expect(rating.getByText("(4)", { exact: true })).toBeVisible();
  await rating.click();
  await expect(page.getByLabel("Variant", { exact: true })).toHaveValue("gift");
  await expect(page.getByRole("heading", { name: "Demo ratings & reviews" })).toBeFocused();
  await page.getByRole("link", { name: "Cart, 1 items" }).first().click();
  await expect(page.getByText("SKU studio-headphones-gift", { exact: true })).toBeVisible();
});

test("PLP keeps sold-out selection, scoped comparison and Back-to-Shop scroll", async ({ page }) => {
  await page.goto("/#/shop?q=Walnut+Globe+Table+Lamp");
  const lamp = page.locator(".catalogue-results .plp-card").filter({ has: page.getByRole("link", { name: "Walnut Globe Table Lamp", exact: true }) });
  await lamp.getByRole("button", { name: "Gift packaging" }).click();
  await expect(lamp.getByText("Out of demo stock")).toBeVisible();
  await expect(lamp.getByRole("link", { name: "Notify Me" })).toHaveAttribute("href", /sku=gift/);
  await expect(lamp.getByRole("button", { name: "Add to Cart", exact: true })).toHaveCount(0);
  await lamp.getByRole("button", { name: "Standard" }).click();
  await expect(lamp.getByRole("button", { name: "Add to Cart", exact: true })).toBeEnabled();
  await lamp.getByRole("button", { name: /Compare Walnut/ }).click();
  await expect(page.getByRole("link", { name: "Compare products (1)" })).toHaveAttribute("href", /first=globe-lamp/);

  await page.goto("/#/shop?sort=name&page=2&view=list");
  const link = page.locator(".catalogue-results .plp-card .card-product-link").nth(3);
  await link.evaluate(node => node.scrollIntoView({block:"center", behavior:"instant"}));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(100);
  await link.click();
  await expect(page).toHaveURL(/#\/listing\/shop\//);
  await page.goBack();
  await expect(page).toHaveURL(/sort=name&page=2&view=list$/);
  await expect(page.locator(".catalogue-results .product-list")).toBeVisible();
  await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(35);
});

test("PLP routes maker and industrial enquiries without adding to the cart", async ({ page }) => {
  await page.goto("/#/shop?category=Handmade+%26+Regional");
  const mat = page.locator(".catalogue-results .plp-card").filter({ has: page.locator('a[href*="/pattamadai-mat"]') });
  if (await mat.getByRole("button", { name: "Standard", exact: true }).count()) {
    await mat.getByRole("button", { name: "Standard", exact: true }).click();
  }
  const custom = mat.getByRole("link", { name: "Request Custom Order" });
  await expect(mat.getByText(/Reed Loom Studio.*MOQ 1/)).toBeVisible();
  await expect(custom).toHaveAttribute("href", /item=pattamadai-mat.*offer=/);
  await page.goto("/#/shop?q=Benchtop+CNC+Router");
  const cnc = page.locator(".catalogue-results .plp-card").filter({ hasText: "Benchtop CNC Router" });
  await expect(cnc.getByText("Quote required", { exact: true })).toBeVisible();
  await expect(cnc.getByRole("button", { name: "Add to Cart" })).toHaveCount(0);
  await cnc.getByRole("link", { name: "Request a Quote" }).click();
  await expect(page).toHaveURL(/#\/connect\?kind=Manufacturing&product=Benchtop\+CNC\+Router/);
});

test("@market connected PLP groups suppliers and batches verified product scores", async ({ page }) => {
  test.skip(process.env.VITE_MARKETPLACE_FOUNDATION !== "1" || !process.env.LOCAIZ_PILOT_PASSWORD, "Disposable Supabase required");
  const lookups: string[][] = [];
  page.on("request", request => {
    if (request.url().endsWith("/rpc/market_plp_review_summaries")) lookups.push(request.postDataJSON().subject_products);
  });
  await page.goto("/#/shop?q=CI+PLP+Review+Fixture");
  const results = page.getByRole("region", { name: "Published marketplace listings" });
  await expect(results.getByText("2 published offers")).toBeVisible();
  const card = results.locator(".plp-card");
  await expect(card).toHaveCount(1);
  const rating = card.getByRole("link", { name: "Rated 3.7 out of 5 based on 16 verified product reviews" });
  await expect(rating.getByText("(16)", { exact: true })).toBeVisible();
  expect(lookups).toEqual([["market-plp-review-fixture"]]);
  await card.getByRole("button", { name: "Standard", exact: true }).click();
  await expect(card.getByText(/MOQ 5/)).toBeVisible();
  await expect(card.getByText("Availability requires supplier confirmation")).toBeVisible();
  const quote = card.getByRole("link", { name: "Request a Quote" });
  const href = (await quote.getAttribute("href"))!;
  expect(href).toContain("supplier=cb000000-0000-4000-8000-000000000001");
  expect(href).toContain("variant=STANDARD");
  expect(href).toContain("qty=5");
  expect(href).toContain("offer=");
  await expect(card.getByRole("button", { name: "Add to Cart" })).toHaveCount(0);
  await card.getByRole("button", { name: "Gift packaging" }).click();
  await expect(card.getByRole("link", { name: "Request Custom Order" })).toHaveAttribute("href", /variant=GIFT/);
  await rating.click();
  await expect(page.getByLabel("Variant", { exact: true })).toHaveValue("GIFT");
  await expect(page.getByRole("heading", { name: "Verified reviews", exact: true })).toBeFocused();
});
