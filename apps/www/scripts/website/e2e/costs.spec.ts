import { expect, test } from "@playwright/test";

test("edits, invalid input and reset keep both annual comparisons in sync", async ({ page }) => {
  await page.goto("/prezzi/#savings");
  const current = page.locator("#current");
  const proposed = page.locator("#proposed");
  const amounts = page.locator("#target-value, #balance-value");
  const rates = page.locator("#target-rate, #balance-rate");
  await expect(rates).toHaveText(["75%", "75%"]);
  await current.fill("0");
  await expect(current).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#balance-value")).toHaveText("—");
  await expect(page.locator("#target-rate")).toHaveText("—");
  await current.fill("36.000");
  await proposed.fill("36000");
  await expect(rates).toHaveText(["0%", "0%"]);
  await proposed.fill("54000");
  await proposed.press("Tab");
  await expect(proposed).toHaveValue("54.000");
  await expect(amounts).toHaveText(["18.000 €", "18.000 €"]);
  await expect(rates).toHaveText(["50%", "50%"]);
  await expect(page.locator("#target-direction")).toContainText("in più");
  await expect(page.locator("#balance-label")).toContainText("Maggior costo");
  await page.locator(".reset-costs").press("Enter");
  await expect(current).toHaveValue("48.000");
  await expect(proposed).toHaveValue("12.000");
  await expect(rates).toHaveText(["75%", "75%"]);
});
