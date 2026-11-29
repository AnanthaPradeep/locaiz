import { expect, test, type Page } from "@playwright/test";

const projects = "/#/account/buying-journey?view=projects";
const password = process.env.LOCAIZ_PILOT_PASSWORD;

async function signIn(page: Page, account: string) {
  await page.getByLabel("Email", { exact: true }).fill(account + "@stock.example.com");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.locator("main form").getByRole("button", { name: "Sign in", exact: true }).click();
}

async function fillBrief(page: Page) {
  await page.getByLabel("Requirement title").fill("Handmade basket sourcing");
  await page.getByLabel("Specifications", { exact: true }).fill("40 cm diameter with loop handles");
  await page.getByLabel("Quantity", { exact: true }).fill("100");
  await page.getByLabel("Sample quantity").fill("2");
  await page.getByLabel("Delivery destination").fill("Chennai");
}

test("demo project draft resumes and reviews the shared brief with at most three makers", async ({ page }) => {
  test.skip(process.env.VITE_MARKETPLACE_FOUNDATION === "1", "Demo build");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const query of ["region=tamil-nadu&craft=Tanjore+painting", "region=tamil-nadu&craft=Pattamadai+reed+mats", "region=kerala&craft=Kerala+mural+art", "region=kerala&craft=Coir+baskets+and+mats"]) {
    await page.goto("/#/sourcing/regional?" + query);
    await page.getByRole("button", { name: "Save maker", exact: true }).click();
  }
  await page.goto("/#/account/buying-journey");
  await page.getByRole("link", { name: "Sourcing Projects", exact: true }).click();
  await page.getByRole("link", { name: "New sourcing project" }).click();
  await page.getByLabel("Project name").fill("December basket order");
  const makers = page.getByRole("group", { name: "Choose up to three saved makers" }).getByRole("checkbox");
  for (const picker of (await makers.all()).slice(0, 3)) await picker.check();
  await expect(makers.nth(3)).toBeDisabled();
  await page.getByRole("button", { name: "Save project draft" }).click();
  await expect(page).toHaveURL(/project=[0-9a-f-]{36}/);
  await page.goto(projects);
  await page.getByRole("link", { name: "Open project" }).click();
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue("December basket order");
  await expect(makers.nth(0)).toBeChecked();
  await fillBrief(page);
  await page.getByRole("button", { name: "Review RFQ" }).click();
  const review = page.getByRole("region", { name: "Project RFQ review" });
  await expect(review).toContainText("Recipients:");
  await expect(review).toContainText("100 units");
  await expect(review).toContainText("Sample quantity: 2");
  await expect(review.getByRole("button", { name: "Confirm and send RFQ" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel("Delivery destination").fill("Coimbatore");
  await expect(review).toHaveCount(0);
});

test("@journey project sends one RFQ, isolates draft visibility and tracks replies per maker", async ({ page, browser, baseURL }) => {
  test.skip(!password || process.env.VITE_MARKETPLACE_FOUNDATION !== "1", "Requires disposable Supabase");
  test.setTimeout(150000);
  await page.goto(projects);
  await signIn(page, "buyer-a");
  await expect(page.getByRole("link", { name: "New sourcing project" })).toBeVisible();
  for (const key of ["010", "020"]) {
    await page.goto("/#/supplier/30000000-0000-4000-8000-000000000" + key);
    await page.getByRole("button", { name: "Save maker", exact: true }).click();
  }
  await page.goto("/#/account/buying-journey?view=makers");
  await page.getByLabel("Private note").first().fill("Buyer-eyes-only shortlist note");
  await page.getByRole("button", { name: "Save note" }).first().click();
  await page.goto(projects);
  await page.getByRole("link", { name: "New sourcing project" }).click();
  await page.getByLabel("Project name").fill("Connected basket project");
  await fillBrief(page);
  await page.getByLabel("Journey Browser Supplier").check();
  await page.getByLabel("Regional Browser Maker").check();
  await page.getByRole("button", { name: "Save project draft" }).click();
  await expect(page).toHaveURL(/project=[0-9a-f-]{36}/);
  const draftUrl = page.url();
  await page.goto("/#/account/sign-in");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await page.goto(draftUrl);
  await signIn(page, "buyer-b");
  await expect(page.getByText("Project unavailable in this account and browser.")).toBeVisible();
  await page.goto("/#/account/sign-in");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await page.goto(draftUrl);
  await signIn(page, "buyer-a");
  await expect(page.getByLabel("Requirement title")).toHaveValue("Handmade basket sourcing");
  await page.getByRole("button", { name: "Review RFQ" }).click();
  const review = page.getByRole("region", { name: "Project RFQ review" });
  await expect(review).toContainText("Recipients: Journey Browser Supplier, Regional Browser Maker");
  await expect(review).not.toContainText("Buyer-eyes-only");
  let submissions = 0;
  await page.route("**/rest/v1/rpc/journey_action", async (route) => {
    if (route.request().method() !== "POST" || route.request().postDataJSON().command !== "submit_rfq") return route.continue();
    submissions++;
    const committed = await route.fetch();
    expect(committed.ok()).toBe(true);
    await route.abort();
  });
  await review.getByRole("button", { name: "Confirm and send RFQ" }).click();
  const replies = page.getByRole("region", { name: "Project supplier replies" });
  await expect(replies.getByText("Request sent", { exact: true })).toHaveCount(2);
  await page.reload();
  await expect(replies.getByText("Request sent", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Confirm and send RFQ" })).toHaveCount(0);
  expect(submissions).toBe(1);
  const first = replies.getByRole("article").filter({ hasText: "Journey Browser Supplier" });
  const second = replies.getByRole("article").filter({ hasText: "Regional Browser Maker" });
  const thread = (await first.getByRole("link", { name: "Open conversation" }).getAttribute("href"))!.split("thread=")[1];
  const seller = await browser.newPage({ baseURL });
  try {
    await seller.goto("/#/business/journey?thread=" + thread);
    await signIn(seller, "seller-b");
    await seller.getByRole("button", { name: "Accept invitation" }).click();
    await seller.getByLabel("Message", { exact: true }).fill("Which finish should we use?");
    await seller.getByRole("button", { name: "Ask for clarification" }).click();
    await expect(seller.getByText("Which finish should we use?")).toBeVisible();
    await replies.getByRole("button", { name: "Refresh replies" }).click();
    await expect(first).toContainText("Clarification needed");
    await expect(second).toContainText("Request sent");
    await seller.getByText("Prepare quote", { exact: true }).click();
    await seller.getByLabel("Unit price (minor units)").fill("15000");
    await seller.getByLabel("Minimum order quantity").fill("10");
    await seller.getByLabel("Production days").fill("3");
    await seller.getByLabel("Expires").fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
    await seller.getByRole("button", { name: "Send quote", exact: true }).click();
    await expect(seller.getByText("Revise quote", { exact: true })).toBeVisible();
    await replies.getByRole("button", { name: "Refresh replies" }).click();
    await expect(first).toContainText("Quote received");
    await expect(second).toContainText("Request sent");
    await replies.getByRole("link", { name: "Compare supplier quotes" }).click();
    await expect(page).toHaveURL(/compare=1/);
    await expect(page.getByRole("region", { name: "Supplier quote comparison" })).toBeVisible();
  } finally {
    await seller.close();
  }
});
