import { join } from "node:path";
import { expect, test } from "@playwright/test";

for (const width of [393, 360]) {
  test(`check outcome and author stay complete at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    await page.goto("/e2e/fixtures/koala-check-refinement.html");
    const row = page.getByTestId("koala-check-row");
    await expect(row).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const status = row.getByText("Non rispettato", { exact: false });
    const author = row.getByText("da Marta Bianchi", { exact: false });
    const statusBox = await status.boundingBox();
    const authorBox = await author.boundingBox();
    expect(authorBox!.y).toBeGreaterThanOrEqual(statusBox!.y + statusBox!.height);
    for (const part of [status, author])
      expect(await part.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await row.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    if (process.env.REFINEMENT_EVIDENCE_DIR)
      await page.screenshot({
        path: join(process.env.REFINEMENT_EVIDENCE_DIR, `checks-${width}.png`),
      });
  });
}
