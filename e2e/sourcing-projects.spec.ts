import { expect, test, type Page } from "@playwright/test";

const projects = "/#/account/buying-journey?view=projects";
const password = process.env.LOCAIZ_PILOT_PASSWORD;
test.use({ actionTimeout: 25000 });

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
  await page.getByRole("button", { name: "Save project draft" }).click();
  const demoBrief = page.getByRole("region", { name: "Illustrative project brief" });
  await demoBrief.getByRole("button", { name: "Edit Illustrative Brief" }).click();
  await demoBrief.getByLabel("Specifications").fill("45 cm diameter with loop handles");
  await demoBrief.getByRole("button", { name: "Review Illustrative Changes" }).click();
  await expect(demoBrief).toContainText("Specifications · Changed");
  await demoBrief.getByRole("button", { name: "Save Illustrative Revision" }).click();
  await page.reload();
  await expect(demoBrief).toContainText("Brief v2");
  await expect(demoBrief).toContainText("No suppliers are contacted.");
});

test("@journey project sends one RFQ, isolates drafts and hands the current decision to sample and order", async ({ page, browser, baseURL }, testInfo) => {
  test.skip(!password || process.env.VITE_MARKETPLACE_FOUNDATION !== "1", "Requires disposable Supabase");
  test.setTimeout(240000);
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
  const requiredBy = new Date(Date.now()+17*86400000).toISOString().slice(0,10);
  await page.getByLabel("Required by", {exact:true}).fill(requiredBy);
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
  const conversation = (await first.getByRole("link", { name: "Open conversation" }).getAttribute("href"))!;
  const thread = new URLSearchParams(conversation.split("?")[1]).get("thread");
  expect(thread).toBeTruthy();
  const seller = await browser.newPage({ baseURL });
  try {
    await seller.goto("/#/business/journey?thread=" + thread);
    await signIn(seller, "seller-b");
    await seller.getByRole("button", { name: "Accept invitation" }).click();
    await seller.getByRole("button", { name: "Acknowledge Brief v1" }).click();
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
    await seller.getByLabel("Transit days").fill("2");
    for (const fee of ["Shipping", "Tax", "Duties", "Other fees"]) await seller.getByLabel(fee + " (minor units)", { exact: true }).fill("0");
    await seller.getByLabel("Can fulfill at the requested destination").check();
    await seller.getByLabel("Sample cost (minor units)").fill("500");
    await seller.getByLabel("Sample lead time (days)").fill("2");
    await seller.getByLabel("Sample delivery option").selectOption("Pickup");
    await seller.getByLabel("Expires").fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
    await seller.getByRole("button", { name: "Send quote", exact: true }).click();
    await expect(seller.getByText("Revise quote", { exact: true })).toBeVisible();
    await replies.getByRole("button", { name: "Refresh replies" }).click();
    await expect(first).toContainText("Quote received");
    await expect(second).toContainText("Request sent");
    await replies.getByRole("link", { name: "Compare supplier quotes" }).click();
    await expect(page).toHaveURL(/compare=1/);
    await expect(page.getByRole("region", { name: "Supplier quote comparison" })).toBeVisible();
    await page.getByRole("link", { name: "Choose for Project" }).click();
    const makerDecision = page.getByRole("region", { name: "Maker Decision" });
    await makerDecision.getByLabel("Why are you choosing this maker?").fill("Sample delivery fits our launch date.");
    await makerDecision.getByRole("button", { name: "Save Decision Draft" }).click();
    await expect(makerDecision.getByText("Decision draft saved privately. The supplier has not been notified.")).toBeVisible();
    await seller.reload();
    await expect(seller.getByRole("button", { name: "Confirm quoted terms" })).toHaveCount(0);
    await expect(seller.getByText("Sample delivery fits our launch date.")).toHaveCount(0);
    await seller.getByText("Revise quote", { exact: true }).click();
    await seller.getByLabel("Unit price (minor units)").fill("16000");
    const sharedBrief = page.getByRole("region", { name: "Project Brief", exact: true });
    await sharedBrief.getByRole("button", { name: "Edit Project Brief" }).click();
    await sharedBrief.getByLabel("Specifications", { exact: true }).fill("45 cm diameter with loop handles");
    await sharedBrief.getByRole("button", { name: "Save Revision Draft" }).click();
    await expect(sharedBrief.getByRole("status")).toContainText("Revision draft saved privately");
    await sharedBrief.getByRole("button", { name: "Review Brief Changes" }).click();
    const briefReview = sharedBrief.getByRole("region", { name: "Review Brief Changes" });
    await expect(briefReview).toContainText("40 cm diameter");
    await expect(briefReview).toContainText("45 cm diameter");
    await briefReview.screenshot({ path: testInfo.outputPath("project-decision-brief-review.png") });
    await page.route("**/rest/v1/rpc/project_brief_action", async (route) => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().command !== "publish") return route.continue();
      const [first, retry] = await Promise.all([route.fetch(), route.fetch()]);
      expect(first.ok() && retry.ok()).toBe(true);
      expect(await first.json()).toEqual(await retry.json());
      await route.fulfill({ response: first });
    });
    await briefReview.getByRole("button", { name: "Publish Revision" }).click();
    await expect(sharedBrief).toContainText("Current brief v2");
    await expect(first).toContainText("Updated quote needed");
    await expect(makerDecision.getByRole("button", { name: "Review Preferred Quote" })).toHaveCount(0);
    const makerBrief = seller.getByRole("region", { name: "Shared project brief" });
    await makerBrief.getByRole("button", { name: "Acknowledge Brief v2" }).click();
    await expect(seller.getByLabel("Unit price (minor units)")).toHaveValue("16000");
    await expect(seller.getByRole("button", { name: "Send revision" })).toBeDisabled();
    await seller.getByRole("button", { name: "Use Current Brief with These Inputs" }).click();
    await replies.getByRole("button", { name: "Refresh replies" }).click();
    await expect(first).toContainText("Acknowledged v2");
    await expect(second).toContainText("Awaiting acknowledgement");
    await seller.getByRole("button", { name: "Send revision" }).click();
    await expect(seller.getByText(/Revision 2 ·/)).toBeVisible();
    await replies.getByRole("button", { name: "Refresh replies" }).click();
    const changes = makerDecision.getByRole("region", { name: "Quote revision changes" });
    await expect(changes.getByText("Quoted unit price · Changed").first()).toBeVisible();
    await expect(makerDecision.getByRole("button", { name: "Review Preferred Quote" })).toHaveCount(0);
    for (const width of [360, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if ([390, 1440].includes(width)) await changes.screenshot({ path: testInfo.outputPath("project-decision-" + width + ".png") });
    }
    await makerDecision.getByRole("button", { name: "Review Latest Quote" }).click();
    await makerDecision.getByRole("button", { name: "Save Decision Draft" }).click();
    await makerDecision.getByRole("button", { name: "Review Preferred Quote" }).click();
    await page.route("**/rest/v1/rpc/project_quote_decision", async (route) => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().command !== "confirm") return route.continue();
      const [first, retry] = await Promise.all([route.fetch(), route.fetch()]);
      expect(first.ok() && retry.ok()).toBe(true);
      expect(await first.json()).toEqual(await retry.json());
      await route.fulfill({ response: first });
    });
    await makerDecision.getByRole("button", { name: "Confirm Preferred Quote", exact: true }).click();
    const handoff = page.getByRole("region", { name: "Selected Maker & Order Progress" });
    await expect(handoff).toContainText("Waiting for supplier confirmation.");
    await seller.reload();
    await seller.getByRole("button", { name: "Confirm quoted terms" }).click();
    await seller.getByRole("button", { name: "Confirm Existing Terms" }).click();
    await expect(seller.getByText(/Quote confirmed/)).toBeVisible();
    await handoff.getByRole("link", { name: "Request Sample" }).click();
    const sample = page.getByRole("region", { name: "Sample approval" });
    const sellerSample = seller.getByRole("region", { name: "Sample approval" });
    await sample.getByText("Review sample request", { exact: true }).click();
    await sample.getByRole("button", { name: "Confirm sample request" }).click();
    await expect(sample).toContainText("Sample status: Requested");
    await seller.reload();
    await sellerSample.getByRole("button", { name: "Mark sample preparing" }).click();
    await sellerSample.getByRole("button", { name: "Mark sample ready for pickup" }).click();
    await page.reload();
    await sample.getByRole("button", { name: "Mark sample received" }).click();
    await sample.getByRole("button", { name: "Approve sample", exact: true }).click();
    await expect(sample).toContainText("Sample status: Approved");
    await page.getByRole("link", { name: "Return to Project" }).click();
    await expect(handoff).toContainText("Approved by buyer");
    await handoff.getByRole("link", { name: "Continue to Order" }).click();
    await page.getByRole("button", { name: "Confirm and create order" }).click();
    await expect(page.getByRole("region", { name: "Approved sample on order" })).toContainText("Quote revision 2");
    await seller.reload();
    const sellerProduction = seller.getByRole("region", { name: "Bulk production tracker" });
    await sellerProduction.getByText("Start production tracking", { exact: true }).click();
    await sellerProduction.getByLabel("Completed quantity").fill("60");
    await sellerProduction.getByRole("button", { name: "Save production update" }).click();
    await expect(sellerProduction).toContainText("60 of 100 completed");
    await page.reload();
    const buyerChanges = page.getByRole("region", { name: "Order changes", exact: true });
    await expect(buyerChanges).toContainText("Eligible for change 40");
    await buyerChanges.getByText("Request an Order Change", { exact: true }).click();
    await buyerChanges.getByLabel("Proposed specification").fill("45 cm baskets with reinforced handles");
    await buyerChanges.getByLabel("Reason for change").fill("Reinforce handles for the remaining shipment");
    await buyerChanges.getByRole("button", { name: "Review Change Request" }).click();
    await buyerChanges.getByRole("button", { name: "Send Change Request" }).click();
    await expect(buyerChanges).toContainText("Change request sent to the maker");
    await seller.reload();
    const makerChanges = seller.getByRole("region", { name: "Order changes", exact: true });
    await makerChanges.getByText("Review Impact", { exact: true }).click();
    await makerChanges.getByLabel("Revised ready date").fill(new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
    await makerChanges.getByLabel("Cost difference in minor units (INR)").fill("1200");
    await makerChanges.getByLabel("Impact and feasibility notes").fill("Our maker can reinforce the remaining 40 handles.");
    await makerChanges.getByRole("button", { name: "Send Change Proposal" }).click();
    await expect(makerChanges).toContainText("Proposal received");
    await page.reload();
    await buyerChanges.getByRole("button", { name: "Review Maker Proposal" }).click();
    await page.route("**/rest/v1/rpc/journey_order_change", async (route) => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().command !== "accept") return route.continue();
      const [accepted, retry] = await Promise.all([route.fetch(), route.fetch()]);
      expect(accepted.ok() && retry.ok()).toBe(true);
      expect(await accepted.json()).toEqual(await retry.json());
      await route.fulfill({ response: accepted });
    });
    await buyerChanges.getByRole("button", { name: "Accept Proposal" }).click();
    const allocation = page.getByRole("region", { name: "Effective specification allocations" });
    await expect(allocation).toContainText("Units 1–60 · Original specification");
    await expect(allocation).toContainText("Units 61–100 · Amendment 1");
    await expect(allocation).toContainText("45 cm baskets with reinforced handles");
    await expect(buyerChanges).toContainText("Payment adjustment has not been processed.");
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await allocation.screenshot({ path: testInfo.outputPath("project-decision-amendment-" + width + ".png"), style: ".mobile-nav{visibility:hidden}" });
    }
    await page.getByRole("link", { name: "Return to Project" }).click();
    await expect(handoff.getByRole("link", { name: "View Order", exact: true })).toBeVisible();
    await handoff.getByRole("link", { name: "Track Production" }).click();
    await expect(page.locator("#project-handoff-production")).toBeFocused();
    await page.getByRole("link", { name: "Return to Project" }).click();
    await handoff.getByRole("link", { name: "View Delivery" }).click();
    await expect(page.locator("#project-handoff-delivery")).toBeFocused();
    await seller.reload();
    const makerDelivery = seller.getByRole("region", { name: "Batch delivery" });
    await makerDelivery.getByRole("region", { name: "Next action" }).getByRole("button", { name: "Prepare delivery batch" }).click();
    await expect(makerDelivery.locator("#prepare-delivery-batch")).toBeFocused();
    await makerDelivery.getByLabel("First unit").fill("1");
    await makerDelivery.getByLabel("Packed quantity").fill("60");
    const batchDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    await makerDelivery.getByLabel("Planned ready date").fill(batchDate);
    await makerDelivery.getByRole("button", { name: "Mark batch packed" }).click();
    const makerBatch = makerDelivery.getByRole("article").filter({ hasText: "Batch 1" });
    await makerBatch.getByLabel("Proposed dispatch date").fill(batchDate);
    await makerBatch.getByLabel("Destination").fill("Chennai");
    await makerBatch.getByRole("button", { name: "Send batch for approval" }).click();
    await expect(makerBatch.getByRole("button", { name: "Send revised handoff for approval" })).toBeVisible();
    const date = new Date();
    const weekOffset = (date.getUTCDay() + 6) % 7 + 3 >= 7 ? 1 : 0;
    const calendarUrl = "/#/business/studio?view=calendar&business=30000000-0000-4000-8000-000000000010&weekOffset=" + weekOffset;
    await seller.goto(calendarUrl);
    const calendar = seller.getByRole("region", { name: "Fulfilment calendar" });
    const commitment = calendar.getByRole("article").filter({ hasText: "Handmade basket sourcing" }).filter({ hasText: "Batch 1" });
    await expect(commitment).toContainText("Awaiting buyer approval");
    await expect(commitment.getByRole("link", { name: /^Dispatch batch/ })).toHaveCount(0);
    await calendar.getByRole("button", { name: "Overdue", exact: true }).click();
    await expect(calendar.getByText("Loading fulfilment commitments")).toHaveCount(0);
    await expect(commitment).toHaveCount(0);
    await calendar.getByRole("button", { name: "This Week", exact: true }).click();
    await expect(commitment).toContainText("Awaiting buyer approval");
    await page.reload();
    const buyerDelivery = page.getByRole("region", { name: "Batch delivery" });
    await buyerDelivery.getByRole("button", { name: "Review handoff", exact: true }).click();
    await expect(page.locator('[id$="-approval"]:focus')).toBeVisible();
    await buyerDelivery.getByRole("button", { name: "Approve batch handoff" }).click();
    await expect(buyerDelivery.getByRole("button", { name: "Approve batch handoff" })).toHaveCount(0);
    await seller.goto("/#/business/studio?view=orders&business=30000000-0000-4000-8000-000000000010");
    const sellerOrders = seller.getByRole("region", { name: "Order attention" });
    await sellerOrders.getByLabel("Filter orders").selectOption("action");
    const sellerRow = sellerOrders.getByRole("article").filter({ hasText: "Handmade basket sourcing" });
    await expect(sellerRow).toHaveCount(1);
    await seller.getByLabel("Active business").selectOption("30000000-0000-4000-8000-000000000020");
    await expect(sellerOrders.getByText(/orders on this page/)).toBeVisible();
    await expect(sellerRow).toHaveCount(0);
    await seller.getByLabel("Active business").selectOption("30000000-0000-4000-8000-000000000010");
    await expect(sellerRow).toHaveCount(1);
    await sellerOrders.screenshot({ path: testInfo.outputPath("project-decision-attention-maker.png") });
    await expect(sellerRow.getByRole("link", { name: "Dispatch batch · Batch 1" })).toBeVisible();
    await seller.goto(calendarUrl);
    await expect(commitment).toContainText("Approved — ready to dispatch");
    await seller.getByLabel("Active business").selectOption("30000000-0000-4000-8000-000000000020");
    await expect(calendar.getByText("Regional Browser Maker", { exact: false })).toBeVisible();
    await expect(commitment).toHaveCount(0);
    await seller.getByLabel("Active business").selectOption("30000000-0000-4000-8000-000000000010");
    await expect(commitment).toContainText("Approved — ready to dispatch");
    for (const width of [390, 1440]) {
      await seller.setViewportSize({ width, height: 900 });
      await expect.poll(() => seller.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await commitment.screenshot({ path: testInfo.outputPath("project-decision-calendar-" + width + ".png"), style: ".mobile-nav{visibility:hidden}" });
    }
    await commitment.getByRole("link", { name: /^Dispatch batch for/ }).press("Enter");
    await expect(makerBatch.locator('form[id$="-handoff"]')).toBeFocused();
    await makerDelivery.screenshot({ path: testInfo.outputPath("project-decision-batch-maker.png"), style: ".mobile-nav{visibility:hidden}" });
    await makerBatch.getByLabel("Carrier").fill("CI test carrier");
    await makerBatch.getByLabel("Tracking number").fill("CI-BATCH-01");
    await makerBatch.getByLabel("Estimated delivery").fill(batchDate);
    await makerBatch.getByRole("button", { name: "Dispatch batch" }).click();
    await expect(makerBatch).toContainText("CI-BATCH-01");
    const scheduleChanges = seller.getByRole("region", {name:"Order changes"});
    await scheduleChanges.getByText("Propose Schedule Change", {exact:true}).click();
    const newReady = new Date(Date.now()+21*86400000).toISOString().slice(0,10);
    await scheduleChanges.getByLabel("New ready date", {exact:true}).fill(newReady);
    await expect(scheduleChanges.getByLabel("Affected quantity", {exact:true})).toHaveValue("40");
    await scheduleChanges.getByLabel("Reason for schedule change").fill("Weaving material is delayed.");
    await scheduleChanges.getByRole("button", {name:"Review Schedule Proposal"}).click();
    await scheduleChanges.getByRole("button", {name:"Send for Buyer Approval"}).click();
    await expect(scheduleChanges.getByRole("article", {name:"Maker schedule change"})).toContainText("Units 61–100");
    await seller.goto(calendarUrl);
    await expect(commitment).toContainText("Dispatched");
    await expect(commitment.getByRole("link", { name: /^Dispatch batch/ })).toHaveCount(0);
    await page.goto("/#/account/buying-journey?view=orders");
    const buyerOrders = page.getByRole("region", { name: "Order attention" });
    await buyerOrders.getByLabel("Filter orders").selectOption("action");
    const buyerRow = buyerOrders.getByRole("article").filter({ hasText: "Handmade basket sourcing" });
    await expect(buyerRow).toHaveCount(1);
    await buyerRow.getByRole("link", {name:"Review schedule change",exact:true}).click();
    await expect(page.locator("#order-schedule-change")).toBeFocused();
    const schedule = page.getByRole("article", {name:"Maker schedule change"});
    await expect(schedule).toContainText("Batch 1 · Units 1–60");
    await schedule.getByRole("button", {name:"Review Schedule Change"}).click();
    const impact = schedule.getByRole("region",{name:"Delivery Deadline Impact"});
    await expect(impact).toContainText("40 units past your delivery deadline");
    for (const width of [390,1440]) {
      await page.setViewportSize({width,height:900});
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await schedule.screenshot({path:testInfo.outputPath("project-decision-maker-schedule-"+width+".png"),style:".mobile-nav{visibility:hidden}"});
    }
    await schedule.getByRole("button", {name:"Accept New Schedule"}).click();
    await expect(allocation).toContainText(newReady);
    const deliveryTab = await page.context().newPage();
    try {
      await deliveryTab.goto(new URL("/#/account/notifications",page.url()).href);
      const alerts = deliveryTab.getByRole("region",{name:"Delivery deadline alerts"});
      const alert = alerts.getByRole("link",{name:/Delivery deadline risk · Handmade basket sourcing/});
      await expect(alert).toHaveCount(1);
      await deliveryTab.reload();
      await expect(alert).toHaveCount(1);
      await alert.click();
      const plan = deliveryTab.getByRole("region",{name:"Buyer delivery plan"});
      await expect(plan).toContainText("40 outstanding units at deadline risk");
      await expect(plan).toContainText("Buyer deadline "+requiredBy);
      for (const width of [390,1440]) {
        await deliveryTab.setViewportSize({width,height:900});
        await expect.poll(()=>deliveryTab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await plan.screenshot({path:testInfo.outputPath("project-decision-delivery-plan-"+width+".png"),style:".mobile-nav{visibility:hidden}"});
      }
    } finally {
      await deliveryTab.close();
    }
    await page.goBack();
    await expect(buyerRow).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await buyerOrders.screenshot({ path: testInfo.outputPath("project-decision-attention-buyer.png"), style: ".mobile-nav{visibility:hidden}" });
    await buyerRow.getByRole("link", { name: "Confirm receipt · Batch 1" }).click();
    const receiptUrl = page.url();
    await expect(buyerDelivery.locator('form[id$="-receipt"]')).toBeFocused();
    await buyerDelivery.getByLabel("Quantity received").fill("58");
    await page.route("**/rest/v1/rpc/journey_batch_delivery", async (route) => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().action !== "receipt") return route.continue();
      const [receipt, retry] = await Promise.all([route.fetch(), route.fetch()]);
      expect(receipt.ok() && retry.ok()).toBe(true);
      expect(await receipt.json()).toEqual(await retry.json());
      await route.fulfill({ response: receipt });
    });
    await buyerDelivery.getByRole("button", { name: "Confirm batch receipt" }).click();
    await expect(buyerDelivery).toContainText("58 received · 2 open shortage");
    await expect(buyerDelivery.getByRole("progressbar")).toHaveAccessibleName("58 of 100 units received, 42 outstanding");
    await expect(buyerDelivery.getByText("Awaiting production", { exact: true }).locator("..")).toContainText("40");
    await page.goBack();
    await expect(buyerOrders.getByLabel("Filter orders")).toHaveValue("action");
    await expect(buyerRow.getByRole("link", { name: "Confirm receipt · Batch 1" })).toHaveCount(0);
    await page.goto(receiptUrl);
    await page.reload();
    await expect(page.getByText("This action is no longer pending. The order has been updated.")).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await buyerDelivery.screenshot({ path: testInfo.outputPath("project-decision-batch-" + width + ".png"), style: ".mobile-nav{visibility:hidden}" });
      await page.locator("#project-handoff-order").screenshot({
        path: testInfo.outputPath("project-decision-order-" + width + ".png"),
        style: ".mobile-nav{visibility:hidden}",
      });
    }
    for (const width of [320, 360, 430, 768, 1024, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => buyerDelivery.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const dark = page.getByRole("button", { name: "Switch to dark theme" });
    if (await dark.isVisible()) await dark.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(buyerDelivery.getByRole("progressbar")).toBeVisible();
    await buyerDelivery.screenshot({ path: testInfo.outputPath("project-decision-batch-dark.png") });
    const recovered = await browser.newPage({ baseURL });
    try {
      await recovered.goto(draftUrl);
      await signIn(recovered, "buyer-a");
      await expect(recovered.getByRole("link", { name: "View Order", exact: true })).toBeVisible();
      await expect(recovered.getByText("Private reason: Sample delivery fits our launch date.")).toBeVisible();
    } finally {
      await recovered.close();
    }
  } finally {
    await seller.close();
  }
});
