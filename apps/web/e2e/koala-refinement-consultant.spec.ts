import { join } from "node:path";
import { expect, test } from "@playwright/test";

for (const width of [393, 360]) {
  test(`consultant name wraps ahead of the unverified badge at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 852 });
    await page.route("**/rpc/consultantShares/**", (route) =>
      route.fulfill({
        json: {
          json: route.request().url().endsWith("/summary")
            ? { consultants: 1, unread: false, canInvite: true }
            : [
                {
                  consultantId: "invented-consultant",
                  name: "Giulia Francesca De Santis",
                  email: "giulia@example.test",
                  firm: "Studio inventato",
                  profession: "Commercialista",
                  shared: false,
                  unread: false,
                },
              ],
        },
      }),
    );
    await page.goto("/e2e/fixtures/koala-consultant-refinement.html");
    await page.getByRole("button", { name: "Condividi con il consulente" }).click();
    const name = page.locator(".consultant-person-label");
    await expect(name).toHaveText("Giulia Francesca De Santis");
    const badge = page.locator(".consultant-person-name .consultant-member-badge");
    await expect(badge).toHaveText("Email non verificata");
    await page.evaluate(() => document.fonts.ready);
    for (const part of [name, badge])
      expect(
        await part.evaluate(
          (node) => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight,
        ),
      ).toBe(true);
    const nameBox = await name.boundingBox();
    const badgeBox = await badge.boundingBox();
    expect(badgeBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height);
    if (process.env.REFINEMENT_EVIDENCE_DIR)
      await page.screenshot({
        path: join(process.env.REFINEMENT_EVIDENCE_DIR, `consultant-${width}.png`),
      });
  });
}
