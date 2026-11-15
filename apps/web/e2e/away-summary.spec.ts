import { join } from "node:path";
import { expect, test } from "@playwright/test";

const evidence = process.env.AWAY_EVIDENCE_DIR;
const fixture = "/e2e/fixtures/away-summary.html";
test("acknowledgment retains pending work; row links and keyboard navigation stay available", async ({
  page,
}) => {
  await page.goto(fixture);
  await expect(page.locator(".away-row")).toHaveCount(8);
  await page.keyboard.press("Escape");
  await expect(page.locator(".away-page")).toHaveCount(0);
  await page.getByTestId("sidebar-away-summary").click();
  await page.locator(".away-row").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".away-row").nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-chat-target]")).toHaveAttribute(
    "data-chat-target",
    /\/app\/g\/direction\?m=message-0/,
  );
  await page.getByTestId("sidebar-away-summary").click();
  await page.getByRole("button", { name: "Ho visto", exact: true }).click();
  await expect(page.locator(".away-row")).toHaveCount(2);
  await expect(page.locator(".away-footer")).toHaveCount(0);
  await expect(page.getByTestId("sidebar-away-summary")).toContainText("2 aspettano te");
  if (evidence) await page.screenshot({ path: join(evidence, "08-dopo-ho-visto.png") });
  await page.locator(".away-row").first().focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".away-page")).toHaveCount(0);
});
test("all completed work expands, collapses and dismisses", async ({ page }) => {
  await page.goto(`${fixture}?scenario=many`);
  await expect(page.locator(".away-row")).toHaveCount(10);
  await page.getByRole("button", { name: "Mostra altri 20" }).click();
  await expect(page.locator(".away-row")).toHaveCount(30);
  await page.getByRole("button", { name: "Mostra meno" }).click();
  await expect(page.locator(".away-row")).toHaveCount(10);
  await page.goto(`${fixture}?scenario=done`);
  await page.getByRole("button", { name: "Ho visto", exact: true }).click();
  await expect(page.getByTestId("sidebar-away-summary")).toHaveCount(0);
  await expect(page.locator(".away-page")).toHaveCount(0);
});
for (const [name, query, width, height] of [
  ["01-tre-gruppi", "", 1440, 1050],
  ["02-solo-fatto", "?scenario=done", 1440, 1050],
  ["03-trenta-lavori", "?scenario=many", 1440, 1050],
  ["04-a-riposo", "?rest=1", 1440, 1050],
  ["05-stretto-a-riposo", "?rest=1", 390, 844],
  ["06-stretto-tre-gruppi", "", 390, 844],
  ["07-scuro-tre-gruppi", "?theme=dark", 1440, 1050],
] as const)
  test(name, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${fixture}${query}`);
    await expect(page.getByTestId("sidebar-away-summary")).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (!query.includes("rest")) {
      const footer = await page.locator(".away-footer").boundingBox();
      expect(footer!.y + footer!.height).toBeLessThanOrEqual(height);
      expect(footer!.y + footer!.height).toBeGreaterThan(height - 2);
    }
    if (evidence) await page.screenshot({ path: join(evidence, `${name}.png`) });
  });

test("uses the approved heading, chevron and Italian singular hour", async ({ page }) => {
  await page.goto(`${fixture}?scenario=many&hour=1`);
  await expect(page.locator(".away-header h1")).toHaveCSS("font-size", "21px");
  await expect(page.locator(".away-header h1")).toHaveCSS("font-weight", "600");
  await expect(page.locator(".away-more .lucide-chevron-down")).toHaveAttribute("width", "14");
  await expect(page.locator(".away-more svg")).toHaveCSS(
    "color",
    await page
      .locator(".away-task")
      .first()
      .evaluate((element) => getComputedStyle(element).color),
  );
  await expect(page.locator(".away-period-desktop")).toHaveText("da ieri all’1:05");
});
