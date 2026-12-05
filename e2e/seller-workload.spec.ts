import { expect, test } from "@playwright/test";

const business = "30000000-0000-4000-8000-000000000075";
const workloadUrl = "/#/business/studio?view=workload&business=" + business;

test("@journey workload previews a quote without reserving capacity", async ({page}, info) => {
  test.skip(process.env.VITE_MARKETPLACE_FOUNDATION !== "1" || !process.env.LOCAIZ_PILOT_PASSWORD, "Requires disposable Supabase");
  await page.goto(workloadUrl);
  await page.getByLabel("Email", {exact: true}).fill("seller-b@stock.example.com");
  await page.getByLabel("Password", {exact: true}).fill(process.env.LOCAIZ_PILOT_PASSWORD!);
  await page.locator("main form").getByRole("button", {name: "Sign in", exact: true}).click();
  const workload = page.getByRole("region", {name: "Workload & Capacity"});
  await expect(workload.getByText("45 baskets", {exact: true})).toBeVisible();
  await expect(workload.getByText("15 baskets", {exact: true})).toBeVisible();
  await workload.getByRole("combobox", {name: "Production group", exact: true}).selectOption({label: "CI Textiles (pieces)"});
  await expect(workload.getByText("No pending production for this group and week.")).toBeVisible();
  await workload.getByRole("combobox", {name: "Production group", exact: true}).selectOption({label: "CI Handmade Baskets (baskets)"});
  await page.getByLabel("Active business").selectOption("30000000-0000-4000-8000-000000000020");
  await expect(workload.getByText("Capacity not set. Create a production group to start planning.")).toBeVisible();
  await page.getByLabel("Active business").selectOption(business);
  await expect(workload.getByText("45 baskets", {exact: true})).toBeVisible();
  for (const width of [320,360,390,430,768,1024,1440,1920]) {
    await page.setViewportSize({width,height:900});
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width === 390 || width === 1440) await workload.screenshot({path: info.outputPath("project-decision-workload-" + width + ".png"), style: ".mobile-nav{visibility:hidden}"});
  }
  await page.goto("/#/business/journey?thread=30000000-0000-4000-8000-000000000078");
  await page.getByText("Prepare quote", {exact:true}).click();
  const preview = page.getByRole("group", {name: "Capacity preview"});
  await preview.getByRole("combobox", {name: "Production group", exact: true}).selectOption({label: "CI Handmade Baskets (baskets)"});
  const date = new Date().toISOString().slice(0,10);
  await preview.getByLabel("Proposed ready date").fill(date);
  await expect(preview.getByText("15 baskets available · 15 baskets over capacity from this quote")).toBeVisible();
  await expect(preview.getByText(/A later configured week has enough capacity/)).toBeVisible();
  const form = page.locator("form").filter({has: preview});
  await form.getByLabel("Unit price (minor units)").fill("1500");
  await form.getByLabel("Minimum order quantity").fill("1");
  await form.getByLabel("Production days").fill("1");
  await form.getByLabel("Expires").fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
  await form.getByRole("button", {name:"Send quote", exact:true}).click();
  await expect(page.getByText("Revise quote", {exact:true})).toBeVisible();
  await expect(page.getByText("Proposed ready date: " + date)).toBeVisible();
  await page.goto(workloadUrl);
  await expect(workload.getByText("45 baskets", {exact:true})).toBeVisible();
  await expect(workload.getByText("15 baskets", {exact:true})).toBeVisible();
  await workload.getByRole("button", {name:"Next week"}).click();
  await workload.getByText("Manage Weekly Capacity", {exact:true}).click();
  await workload.getByLabel("Weekly capacity quantity").fill("0");
  await workload.getByRole("button", {name:"Save weekly capacity"}).click();
  await expect(workload.getByText("Weekly capacity saved.")).toBeVisible();
  await page.reload();
  await workload.getByText("Manage Weekly Capacity", {exact:true}).click();
  await expect(workload.getByLabel("Weekly capacity quantity")).toHaveValue("0");
});
