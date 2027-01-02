import { expect, test } from "@playwright/test";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  rpc,
  signup,
} from "../helpers/helpers";

// SECONDFIRE: brand
test("does not ask for a GitHub star after a few messages", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signup(page, `star-prompt-${Date.now()}@secondfire.test`, "password12", "Sample");
  await completeOnboarding(page);
  await rpc(page, "onboarding/dismissFocus", { botId: activeBotId(page) });
  // SECONDFIRE: brand

  const composer = page.getByRole("combobox", { name: /Message/ });
  await composer.fill("What should I work on today?");
  await composer.press("Enter");

  const prompt = page.getByRole("complementary", { name: "Star on GitHub" });
  // SECONDFIRE: brand
  await expect(prompt).toHaveCount(0);
  await captureScreenshot(page, testInfo, "github-star-prompt");

  await page.reload();
  await composer.fill("And tomorrow?");
  await composer.press("Enter");
  await expect(
    page.getByTestId("transcript").getByText("And tomorrow?", { exact: true }),
  ).toBeVisible();
  await expect(prompt).toHaveCount(0); // SECONDFIRE: brand
});
