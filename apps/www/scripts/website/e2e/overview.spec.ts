import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test("invoice choices, undo and reset stay in sync across the overview and approvals", async ({
  page,
}) => {
  await page.goto("/");
  const dialog = page.locator("#modal");
  const count = page.locator(".summary [data-num]");
  const waiting = page.locator(".asks [data-ask]:visible");
  const done = page.locator(".done button[data-case]").first();
  const next = page.locator(".tasks .task").first();
  await next.locator("[data-case]").first().click();
  await dialog.locator("[data-choice='1']").click();
  await expect(count).toHaveText("5");
  await expect(next).toHaveAttribute("data-index", "1");
  await expect(waiting.first()).toHaveAttribute("data-ask", "1");
  await expect(done).toHaveAttribute("data-case", "0");
  await dialog.locator("[data-undo]").click();
  await expect(count).toHaveText("6");
  await dialog.locator("[data-choice='0']").click();
  await expect(dialog.locator(".answer:visible")).toContainText("F-2841");
  await dialog.locator("[data-next]").click();
  await dialog.locator("[data-choice='0']").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".bars em")).toContainText("8%");
  await expect(count).toHaveText("4");
  await page.locator(".runner button").click();
  await expect(count).toHaveText("6");
  await expect(next).toHaveAttribute("data-index", "0");
  await expect(page.locator(".bars em")).toContainText("4%");
});

test("mobile search, sources and guest permissions lead back to the right case", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/");
  await page.keyboard.press("Control+k");
  const dialog = page.locator("#modal");
  const field = dialog.getByRole("searchbox");
  await expect(field).toBeFocused();
  await field.fill("O-4827");
  await expect(dialog.locator(".found button:visible")).toHaveCount(1);
  await dialog.locator(".found button:visible").click();
  await expect(dialog.locator(".kicker")).toContainText("O-4827");
  await page.keyboard.press("Escape");
  await page.locator(".actor-row [data-actor='2']").click();
  await expect(page.locator(".memory-card")).toHaveAttribute("data-case", "1");
  await page.locator(".guest").click();
  await expect(dialog.locator(".numbers > div:last-child strong")).toHaveText("0");
  await page.keyboard.press("Escape");
  await page.locator('.qfilter a[href="#domanda-6"]').click();
  await expect(page.locator("#domanda-6")).toHaveJSProperty("open", true);
  await expect(page.locator(".accordion details[open]")).toHaveCount(1);
});
