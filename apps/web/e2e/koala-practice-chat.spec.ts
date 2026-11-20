import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Koala fork, chat di pratica: both sides at a phone's width and a desktop's, light and dark.
// Nothing spills sideways; the agent's coloured koala is drawn; the texts are Italian.
const screens = [
  "company-chat",
  "consultant-list",
  "consultant-chat",
  "consultant-no-model",
] as const;
for (const width of [393, 1280])
  for (const theme of ["light", "dark"] as const)
    for (const screen of screens)
      test(`${screen} at ${width}, ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 393 ? 852 : 900 });
        await page.goto(`/e2e/fixtures/koala-practice-chat.html?screen=${screen}&theme=${theme}`);
        const main = page.getByTestId("koala-practice-chat");
        await expect(main).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        if (screen === "consultant-list") {
          await expect(page.getByRole("heading", { name: "Le tue pratiche" })).toBeVisible();
          await expect(main.getByText("Panificio Immaginario").first()).toBeVisible();
        } else {
          await expect(page.getByRole("heading", { name: "Bilancio 2026" })).toBeVisible();
          await expect(main.getByText("Commercialista: Marco Bianchi")).toBeVisible();
          await expect(main.locator("svg, img").first()).toBeVisible();
          await expect(
            main
              .getByText("Il canone inventato è 500 euro al mese.")
              .or(main.getByText("Qual è il canone di locazione del capannone?"))
              .first(),
          ).toBeVisible();
        }
        if (screen === "company-chat" && width === 1280) {
          await expect(main.getByText("Invita il commercialista").first()).toBeVisible();
          await expect(main.getByText("In attesa").first()).toBeVisible();
        }
        if (screen === "consultant-chat" || screen === "consultant-no-model")
          await expect(main.getByText("Invita il commercialista")).toHaveCount(0);
        if (screen === "consultant-no-model") {
          await main.getByLabel("Messaggio").fill("Qual è il canone di locazione?");
          await main.getByText("Chiedi a Lia").click();
          await main.getByRole("button", { name: "Invia" }).click();
          await expect(main.getByRole("form", { name: "Collega il tuo modello" })).toBeVisible();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        if (process.env.KOALA_SCREENS_DIR)
          await page.screenshot({
            path: join(
              process.env.KOALA_SCREENS_DIR,
              `${screen}-${width}-${theme === "light" ? "chiaro" : "scuro"}.png`,
            ),
            fullPage: true,
          });
      });
