import { expect, test } from "@playwright/test";

test.use({ locale: "en-US", channel: "chrome" });

test("starts sign-in in Italian despite an English browser", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Accedi", exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  expect(await page.evaluate(() => navigator.language)).toBe("en-US");
  await expect(page.getByText("Rakazo", { exact: false })).toHaveCount(0);
});

test("keeps an explicit English choice on the signed-out page", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("rakazo.uiLocale", "en"));
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
});
