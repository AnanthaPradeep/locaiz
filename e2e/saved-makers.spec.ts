import { expect, test } from "@playwright/test";

const shortlist = "/#/account/buying-journey?view=makers";
const regional = "/#/sourcing/regional?";

test("demo maker saves stay in sync and carry craft context into a request", async ({ page }) => {
  test.skip(process.env.VITE_MARKETPLACE_FOUNDATION === "1", "Demo build");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const query of [
    "region=tamil-nadu&craft=Tanjore+painting",
    "region=tamil-nadu&craft=Pattamadai+reed+mats",
    "region=kerala&craft=Kerala+mural+art",
    "region=kerala&craft=Coir+baskets+and+mats",
  ]) {
    await page.goto(regional + query);
    await page.getByRole("button", { name: "Save maker", exact: true }).click();
    await expect(page.getByRole("button", { name: "Maker saved" })).toBeDisabled();
    await page.getByRole("link", { name: /View maker profile/ }).click();
    await expect(page.getByRole("button", { name: "Maker saved" }).first()).toBeDisabled();
  }
  await page.goto("/#/account/buying-journey");
  await page.getByRole("link", { name: "Saved Makers", exact: true }).click();
  await expect(page.getByText("Sample maker · Illustrative order terms")).toHaveCount(4);
  await page.getByLabel("Shortlist name").fill("Regional craft suppliers");
  await page.getByRole("button", { name: "Save shortlist name" }).click();
  const card = page.getByRole("article").filter({ has: page.getByRole("link", { name: "Kerala Mural Workshop" }) });
  await card.getByLabel("Private note").fill("Ask about framed samples");
  await card.getByRole("button", { name: "Save note" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Regional craft suppliers" })).toBeVisible();
  await expect(card.getByLabel("Private note")).toHaveValue("Ask about framed samples");
  const choices = page.getByRole("checkbox", { name: /^Compare / });
  for (const choice of (await choices.all()).slice(0, 3)) await choice.check();
  await expect(choices.nth(3)).toBeDisabled();
  await expect(page.getByRole("region", { name: "Maker comparison" }).getByRole("article")).toHaveCount(3);
  await page.getByLabel("State", { exact: true }).selectOption("Kerala");
  await page.getByLabel("Craft", { exact: true }).selectOption("Kerala mural art");
  await page.getByLabel("Supplier type").selectOption("Artisan");
  await expect(page.getByRole("link", { name: "Start RFQ" })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await card.getByRole("link", { name: "Start RFQ" }).click();
  await expect(page.getByLabel("Requirement", { exact: true })).toHaveValue("Kerala mural art");
  await expect(page.getByLabel("Specifications")).toHaveValue(/Preferred sample maker: Kerala Mural Workshop/);
  await expect(page.getByLabel("Specifications")).not.toHaveValue(/framed samples/);
  await page.goto("/#/global");
  const manufacturer = page.getByRole("article").filter({ hasText: "Weft Works Manufacturing" });
  await manufacturer.getByRole("button", { name: "Save maker", exact: true }).click();
  await manufacturer.getByRole("link", { name: "Weft Works Manufacturing" }).click();
  await expect(page.getByRole("button", { name: "Maker saved" })).toBeDisabled();
  await page.getByRole("link", { name: "Saved Makers", exact: true }).click();
  const savedManufacturer = page.getByRole("article").filter({ hasText: "Weft Works Manufacturing" });
  await savedManufacturer.getByRole("button", { name: "Remove maker" }).click();
  await page.reload();
  await expect(savedManufacturer).toHaveCount(0);
});

test("@market connected shortlist is isolated across sign-ins and opens a prefilled RFQ", async ({ page }) => {
  const password = process.env.LOCAIZ_PILOT_PASSWORD;
  test.skip(!password || process.env.VITE_MARKETPLACE_FOUNDATION !== "1", "Requires disposable Supabase");
  async function signIn(email: string) {
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.locator("main form").getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByLabel("Shortlist name")).toBeVisible();
  }
  async function signOut() {
    await page.goto("/#/account/sign-in");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await page.goto(shortlist);
  }
  await page.goto(shortlist);
  await signIn("buyer-a@stock.example.com");
  await page.goto(regional + "region=tamil-nadu&craft=Tanjore+painting");
  const maker = page.getByRole("article").filter({ hasText: "Regional Browser Maker" });
  await maker.getByRole("button", { name: "Save maker", exact: true }).click();
  await maker.getByRole("link", { name: /View maker profile/ }).click();
  await expect(page.getByRole("button", { name: "Maker saved" })).toBeDisabled();
  await page.goto(shortlist);
  await page.getByLabel("Private note").fill("Account A preferred supplier");
  await page.getByRole("button", { name: "Save note" }).click();
  await page.reload();
  await expect(page.getByLabel("Private note")).toHaveValue("Account A preferred supplier");
  await page.getByRole("link", { name: "Start RFQ" }).click();
  await expect(page.getByLabel("Requirement title")).toHaveValue("Tanjore painting");
  await expect(page.getByLabel("Regional Browser Maker")).toBeChecked();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeVisible();
  await signOut();
  await signIn("seller-b@stock.example.com");
  await expect(page.getByText("No saved makers yet.")).toBeVisible();
  await signOut();
  await signIn("buyer-a@stock.example.com");
  await expect(page.getByLabel("Private note")).toHaveValue("Account A preferred supplier");
});
