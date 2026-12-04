import { expect, test, type Page } from "@playwright/test";

const href = "/#/account/buying-journey?view=orders";
const connected = process.env.VITE_MARKETPLACE_FOUNDATION === "1";
const password = process.env.LOCAIZ_PILOT_PASSWORD;

async function openAs(page: Page, account: string) {
  await page.goto(href);
  await page.getByLabel("Email", { exact: true }).fill(account + "@stock.example.com");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.locator("main form").getByRole("button", { name: "Sign in", exact: true }).click();
}

test("public Orders explains that live order data requires a connected marketplace", async ({ page }) => {
  test.skip(connected, "Demo build");
  await page.goto("/#/account/buying-journey");
  await page.getByRole("navigation", { name: "Buying activity" }).getByRole("link", { name: "Orders", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My Orders" })).toBeVisible();
  await expect(page.getByRole("link", { name: "demo catalogue" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Order attention" })).toHaveCount(0);
});

test("@journey order attention consolidates ten orders, handles retry and hides other buyer orders", async ({ page, browser, baseURL }, testInfo) => {
  test.skip(!connected || !password, "Requires disposable Supabase");
  test.setTimeout(90000);
  const routePattern = /\/rest\/v1\/journey_orders(?:\?|$)/;
  await openAs(page, "buyer-attention");
  const list = page.getByRole("region", { name: "Order attention" });
  const fixtures = list.getByRole("article").filter({ hasText: "Attention fixture" });
  await expect(fixtures).toHaveCount(10);
  await page.route(routePattern, (route) => route.fulfill({ status: 400, json: { message: "Test interruption" } }));
  await page.reload();
  await expect(list.getByRole("alert")).toBeVisible({ timeout: 30000 });
  await page.unroute(routePattern);
  await list.getByRole("button", { name: "Retry orders" }).click();
  await expect(fixtures).toHaveCount(10);
  await list.getByLabel("Filter orders").selectOption("action");
  await expect(fixtures).toHaveCount(2);
  const first = fixtures.filter({ has: page.getByRole("heading", { name: "Attention fixture 1", exact: true }) });
  await expect(first).toHaveCount(1);
  await expect(first.getByRole("link", { name: "Confirm receipt · Batch 1" })).toBeVisible();
  const privateAction = await first.getByRole("link", { name: "Confirm receipt · Batch 1" }).getAttribute("href");
  await first.getByText("View all actions · +1 more").click();
  await expect(first.getByRole("link", { name: "Review handoff · Batch 2" })).toBeVisible();
  for (const width of [320, 360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if ([390, 1440].includes(width)) {
      await list.screenshot({ path: testInfo.outputPath("project-decision-attention-" + width + ".png"), style: ".mobile-nav{visibility:hidden}" });
    }
  }
  await list.getByLabel("Filter orders").selectOption("waiting");
  await expect(fixtures).toHaveCount(7);
  await list.getByLabel("Filter orders").selectOption("completed");
  await expect(fixtures).toHaveCount(1);
  const other = await browser.newPage({ baseURL });
  try {
    await openAs(other, "buyer-a");
    const otherList = other.getByRole("region", { name: "Order attention" });
    await expect(otherList.getByText(/orders on this page/)).toBeVisible();
    await expect(otherList.getByRole("heading", { name: /Attention fixture/ })).toHaveCount(0);
    await other.goto("/" + privateAction);
    await expect(other.getByRole("alert").filter({ hasText: "Conversation unavailable." })).toBeVisible();
  } finally {
    await other.close();
  }
});
