import { expect, test } from "@playwright/test";

test("Home collections keep a single row and page to the last filled view", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 930, height: 900 });
  await page.goto("/#/");
  const track = page.getByRole("list", { name: "Trending finds" });
  const collection = track.locator("..");
  const next = collection.getByRole("button", { name: "Next Trending finds" });
  const previous = collection.getByRole("button", { name: "Previous Trending finds" });
  const visible = track.locator(":scope > li:not([inert])");
  await expect(visible).toHaveCount(3);
  const scrollbar = collection.getByRole("slider", { name: "Scroll Trending finds" });
  await expect(scrollbar).toBeVisible();
  await expect(previous.locator("svg")).toBeVisible();
  await expect(next.locator("svg")).toBeVisible();
  await expect(previous).toHaveAttribute("aria-disabled", "true");
  await expect(track.locator(":scope > li")).toHaveCount(4);
  await expect(collection.locator(".home-collection-controls")).toHaveText("");
  await expect(scrollbar).toHaveAttribute("aria-valuetext", "1–3 of 4");
  await collection.screenshot({ path: testInfo.outputPath("trending-tablet-initial.png") });
  await next.press("Enter");
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await expect(scrollbar).toHaveValue("1");
  await expect(scrollbar).toHaveAttribute("aria-valuetext", "2–4 of 4");
  await expect(visible.getByRole("link", { name: "Handmade Stoneware Cups" })).toBeVisible();
  expect(await track.locator(":scope > li").evaluateAll((tiles) =>
    new Set(tiles.map((tile) => tile.getBoundingClientRect().top)).size)).toBe(1);
  await collection.screenshot({ path: testInfo.outputPath("trending-tablet-final.png") });
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(scrollbar).toHaveAttribute("aria-valuetext", "2–4 of 4");
  await previous.click();
  await expect(previous).toHaveAttribute("aria-disabled", "true");
  const scrollbarBounds = (await scrollbar.boundingBox())!;
  await scrollbar.click({ position: { x: scrollbarBounds.width - 6, y: scrollbarBounds.height / 2 } });
  await expect(scrollbar).toHaveAttribute("aria-valuetext", "2–4 of 4");
  await scrollbar.press("Home");
  await expect(previous).toHaveAttribute("aria-disabled", "true");

  for (const [width, count] of [[320, 1], [390, 2], [650, 2], [651, 3], [768, 3], [930, 3], [950, 3], [951, 4], [1440, 4]]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(visible).toHaveCount(count);
    await expect(next).toHaveCount(count < 4 ? 1 : 0);
    await expect(scrollbar).toHaveCount(count < 4 ? 1 : 0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }

  const tamil = page.getByRole("list", { name: "Tamil Nadu crafts" }).locator("..");
  const kerala = page.getByRole("list", { name: "Kerala crafts" }).locator("..");
  await expect(kerala.getByRole("slider")).toHaveAttribute("aria-valuetext", "1–4 of 8");
  await tamil.getByRole("button", { name: "Next Tamil Nadu crafts" }).click();
  await expect(tamil.getByRole("slider")).toHaveAttribute("aria-valuetext", "5–8 of 8");
  await expect(kerala.getByRole("slider")).toHaveAttribute("aria-valuetext", "1–4 of 8");
  await expect(page.getByRole("button", { name: "Next featured manufacturers" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.getByRole("button", { name: "Next featured manufacturers" })).toBeVisible();
});

test("a native horizontal touch gesture changes the visible range", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 900 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.goto("/#/");
    const track = page.getByRole("list", { name: "Trending finds" });
    await track.scrollIntoViewIfNeeded();
    const { x, y, width } = (await track.boundingBox())!;
    const touchY = y + 80;
    const session = await context.newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width - 30, y: touchY }] });
    for (const fraction of [0.2, 0.4, 0.6, 0.8, 1]) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + width - 30 - 225 * fraction, y: touchY }] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(track.locator("..").getByRole("slider")).toHaveAttribute("aria-valuetext", /[23]–[34] of 4/);
    await expect(page).toHaveURL(/#\/$/);
  } finally {
    await context.close();
  }
});
