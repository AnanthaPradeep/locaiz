import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`skip link only appears when focused at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/shop");
    await expect(page.locator("html")).toHaveAttribute("data-startup", "ready");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toHaveCSS("clip-path", "inset(50%)");
    for (let attempt = 0; attempt < 4; attempt++) {
      await page.keyboard.press("Tab");
      if (await skip.evaluate((link) => document.activeElement === link)) break;
    }
    await expect(skip).toBeFocused();
    await expect(skip).toHaveCSS("clip-path", "none");
    const bounds = await skip.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Enter");
    await expect(page.locator("#content")).toBeFocused();
    await expect(skip).toHaveCSS("clip-path", "inset(50%)");
    await expect(page).toHaveURL(/#\/shop/);
    await page.keyboard.press("Tab");
    await expect(page.locator("#content")).not.toBeFocused();
  });
}
