import { expect, test } from "@playwright/test";
import { captureScreenshot, completeOnboarding, openBotPanel, signup } from "../helpers/helpers";

test("bot settings edit and persist the Koala appearance", async ({ page }, testInfo) => {
  const stamp = Date.now();
  await signup(page, `avatar-studio-${stamp}@rakazo.test`, "password12", "Avatar Studio");
  await completeOnboarding(page);
  await page.goto("/app");
  await page.waitForURL(/\/app\/[^/]+$/);

  // Koala: the capsule opens a menu; on a wide screen the panel has its own key.
  await page.getByTestId("koala-panel-key").click();
  const settings = page.getByTestId("bot-settings");
  await expect(settings).toBeVisible();

  await settings.getByTestId("avatar-studio-trigger").click();
  const studio = page.getByTestId("avatar-studio");
  await expect(studio).toBeVisible();
  await expect(studio.getByRole("heading", { name: "Appearance", exact: true })).toBeVisible();
  await expect(studio.getByTestId("avatar-studio-bot-tab")).toBeVisible();
  await expect(studio.getByRole("tab", { name: "Original", exact: true })).toHaveCount(0);
  await expect(studio.locator(".rakazo-organic-avatar")).toHaveCount(0);
  const ears = studio.getByRole("button", { name: "Ears: Fringed", exact: true });
  const nose = studio.getByRole("button", { name: "Nose: Triangle", exact: true });
  await ears.click();
  await nose.click();
  await studio.getByRole("button", { name: "Color: Yellow", exact: true }).click();
  await expect(ears).toHaveAttribute("aria-pressed", "true");
  await expect(nose).toHaveAttribute("aria-pressed", "true");
  await expect(
    studio.locator('svg[data-ears="ciuffo"][data-nose="triangolo"]').first(),
  ).toBeVisible();
  await captureScreenshot(page, testInfo, "koala-appearance-draft");
  await studio.getByRole("button", { name: "Save", exact: true }).click();
  await page.reload();
  await openBotPanel(page);
  await page.getByTestId("bot-settings").getByTestId("avatar-studio-trigger").click();
  await expect(ears).toHaveAttribute("aria-pressed", "true");
  await expect(nose).toHaveAttribute("aria-pressed", "true");
  await studio.getByRole("button", { name: "Ears: Small and high", exact: true }).click();
  await studio.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByTestId("bot-settings").getByTestId("avatar-studio-trigger").click();
  await expect(ears).toHaveAttribute("aria-pressed", "true");
  await captureScreenshot(page, testInfo, "koala-appearance-saved");
});
