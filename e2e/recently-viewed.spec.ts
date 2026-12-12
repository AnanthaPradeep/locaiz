import { expect, test, type Page } from "@playwright/test";

const ids = ["studio-headphones", "wireless-earbuds", "bluetooth-speaker", "usb-c-hub",
  "digital-alarm-clock", "mechanical-keyboard", "wireless-mouse", "laptop-stand", "gan-charger"];
const section = (page: Page) => page.getByRole("region", { name: "Recently viewed" });
const cards = (page: Page) => section(page).locator(".card-product-link");

async function view(page: Page, id: string) {
  await page.goto("/#/listing/shop/" + id);
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem("locaiz-demo-v1") ?? "{}").state?.recent?.[0])).toBe(id);
}

test("recent products track PDPs, survive a new context and clear independently", async ({ page, context, browser, baseURL }) => {
  await page.goto("/#/");
  await expect(section(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Trending finds" })).toBeVisible();
  const lamp = page.locator(".listing-card").filter({ hasText: "Walnut Globe Table Lamp" });
  await lamp.getByRole("button", { name: "Add to Cart" }).click();
  await lamp.getByRole("button", { name: "Add Walnut Globe Table Lamp to wishlist" }).click();
  await expect(section(page)).toHaveCount(0);
  await page.goto("/#/shop");
  await page.getByRole("button", { name: "Quick view Studio Wireless Headphones" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/#/");
  await expect(section(page)).toHaveCount(0);
  for (const id of ["studio-headphones", "stoneware-cups", "studio-headphones"]) await view(page, id);
  await page.goto("/#/");
  await expect(cards(page)).toHaveText(["Studio Wireless Headphones", "Handmade Stoneware Cups"]);
  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  const restored = await browser.newContext({ baseURL, storageState: await context.storageState() });
  try {
    const other = await restored.newPage();
    await other.goto("/#/");
    await expect(cards(other)).toHaveText(["Studio Wireless Headphones", "Handmade Stoneware Cups"]);
    await cards(other).last().click();
    await expect(other).toHaveURL(/stoneware-cups$/);
    await expect.poll(() => other.evaluate(() =>
      JSON.parse(localStorage.getItem("locaiz-demo-v1") ?? "{}").state?.recent?.[0])).toBe("stoneware-cups");
    await other.goto("/#/");
    await expect(cards(other).first()).toHaveText("Handmade Stoneware Cups");
    await section(other).getByRole("button", { name: "Clear history" }).press("Enter");
    await expect(section(other)).toHaveCount(0);
    await expect(other.getByRole("heading", { name: "Trending finds" })).toBeFocused();
    await other.reload();
    await expect(section(other)).toHaveCount(0);
    await expect(other.getByRole("link", { name: "Cart, 1 items" })).toBeVisible();
    await expect(other.getByRole("link", { name: "Wishlist, 1 saved products" })).toBeVisible();
    await view(other, "everyday-tote");
    await other.goto("/#/");
    await expect(cards(other)).toHaveText(["Everyday Canvas Tote"]);
  } finally {
    await restored.close();
  }
});

test("history still works in the current page when browser storage is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
  });
  await page.goto("/#/");
  await page.getByRole("link", { name: "View Studio Wireless Headphones", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Studio Wireless Headphones", exact: true })).toBeVisible();
  await page.goBack();
  await expect(cards(page)).toHaveText(["Studio Wireless Headphones"]);
});

test("PDP history keeps genuinely viewed recommendations and ignores unavailable links", async ({ page }) => {
  await page.goto("/#/listing/shop/globe-lamp?item=globe-lamp&sku=removed");
  await expect(page.getByRole("heading", { name: "Shared variant unavailable" })).toBeVisible();
  await page.goto("/#/account/recent");
  await expect(section(page).getByText("No products viewed yet.")).toBeVisible();
  await view(page, "wireless-earbuds");
  await view(page, "audio-pads");
  await view(page, "studio-headphones");
  await expect(cards(page)).toHaveText(["Studio Headphone Replacement Pads", "True Wireless Earbuds"]);
  await expect(page.getByRole("region", { name: "Similar Products" }).getByRole("link", { name: "True Wireless Earbuds" })).toBeAttached();
  await page.goto("/#/account/recent");
  await expect(cards(page)).toHaveText(["Studio Wireless Headphones", "Studio Headphone Replacement Pads", "True Wireless Earbuds"]);
  await section(page).getByRole("button", { name: "Clear history" }).click();
  await expect(section(page).getByText("No products viewed yet.")).toBeVisible();
  await page.goto("/#/");
  await expect(section(page)).toHaveCount(0);
});

test("eight recent cards use the existing carousel on desktop and mobile", async ({ page }, testInfo) => {
  for (const id of ids) await view(page, id);
  await page.goto("/#/");
  await expect(cards(page)).toHaveCount(8);
  await expect(cards(page).first()).toHaveAttribute("href", "#/listing/shop/gan-charger");
  await expect(cards(page).filter({ hasText: "Studio Wireless Headphones" })).toHaveCount(0);
  const scrollbar = section(page).getByRole("slider", { name: "Scroll Recently viewed" });
  await expect(scrollbar).toBeVisible();
  await section(page).getByRole("button", { name: "Next Recently viewed" }).press("Enter");
  await expect(scrollbar).toHaveValue("4");
  await scrollbar.press("Home");
  await expect(scrollbar).toHaveValue("0");
  await section(page).screenshot({ path: testInfo.outputPath("recently-viewed-desktop.png") });
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(section(page).getByRole("list").locator(":scope > li:not([inert])")).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await section(page).screenshot({ path: testInfo.outputPath("recently-viewed-mobile.png"), style: ".mobile-nav{visibility:hidden}" });
});

test("legacy stored history filters unknown products and tolerates malformed values", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("history-seeded")) {
      localStorage.setItem("locaiz-demo-v1", JSON.stringify({ state: { recent: ["removed-product", {}, "globe-lamp", "globe-lamp"] }, version: 0 }));
      sessionStorage.setItem("history-seeded", "yes");
    }
  });
  await page.goto("/#/");
  await expect(cards(page)).toHaveText(["Walnut Globe Table Lamp"]);
  await page.evaluate(() => {
    localStorage.setItem("locaiz-demo-v1", JSON.stringify({ state: { recent: "invalid" }, version: 0 }));
  });
  await page.reload();
  await expect(section(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Trending finds" })).toBeVisible();
});

test("@market recent history is isolated when accounts switch on one browser", async ({ page }) => {
  const password = process.env.LOCAIZ_PILOT_PASSWORD;
  test.skip(process.env.VITE_MARKETPLACE_FOUNDATION !== "1" || !password, "Requires connected test accounts");

  async function signIn(account: string) {
    await page.goto("/#/account/sign-in");
    await page.getByLabel("Email", { exact: true }).fill(account + "@stock.example.com");
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.locator("main form").getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  }
  async function signOut() {
    await page.goto("/#/account/sign-in");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  }

  await signIn("buyer-a");
  await page.goto("/#/listing/shop/stoneware-cups");
  await expect.poll(() => page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("locaiz-demo-v1") ?? "{}").state;
    return Object.values(state?.recentByAccount ?? {});
  })).toEqual([["stoneware-cups"]]);
  await page.goto("/#/");
  await expect(cards(page)).toHaveText(["Handmade Stoneware Cups"]);
  await page.goto("/#/listing/shop/market-restock-browser");
  await expect(page.getByRole("heading", { name: "CI Restock Lamp" })).toBeVisible();
  await expect(cards(page)).toHaveText(["Handmade Stoneware Cups"]);
  await page.goto("/#/account/recent");
  await expect(cards(page)).toHaveText(["CI Restock Lamp", "Handmade Stoneware Cups"]);
  await signOut();
  await signIn("buyer-b");
  await page.goto("/#/listing/shop/globe-lamp");
  await expect.poll(() => page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("locaiz-demo-v1") ?? "{}").state;
    return Object.values(state?.recentByAccount ?? {});
  })).toEqual([["market-restock-browser", "stoneware-cups"], ["globe-lamp"]]);
  await page.goto("/#/");
  await expect(cards(page)).toHaveText(["Walnut Globe Table Lamp"]);
  await signOut();
  await signIn("buyer-a");
  await page.goto("/#/");
  await expect(cards(page)).toHaveText(["CI Restock Lamp", "Handmade Stoneware Cups"]);
});
