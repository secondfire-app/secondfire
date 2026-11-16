import { join } from "node:path";
import { expect, test } from "@playwright/test";

for (const width of [393, 360]) {
  test(`mention groups use the existing group symbol at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/e2e/fixtures/koala-person-calls.html");
    const group = page.getByRole("option").filter({ hasText: "Progetto" });
    const person = page.getByRole("option").filter({ hasText: "Giulia" });
    await expect(group.locator(".rakazo-group-avatar svg")).toBeVisible();
    await expect(person.locator(".rounded-full")).toHaveText("G");
    await page.evaluate(() => document.fonts.ready);
    if (process.env.REFINEMENT_EVIDENCE_DIR)
      await page.screenshot({
        path: join(process.env.REFINEMENT_EVIDENCE_DIR, `mentions-${width}.png`),
      });
  });
}
