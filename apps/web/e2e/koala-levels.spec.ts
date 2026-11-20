import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Koala fork, livelli di riservatezza: the upload (a level menu per file, from Privato) and the
// document with its level, at a phone's width and a desktop's, light and dark. Nothing spills
// sideways.
for (const width of [393, 1280])
  for (const theme of ["light", "dark"] as const)
    for (const screen of ["upload", "document"] as const)
      test(`${screen} at ${width}, ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 393 ? 852 : 900 });
        await page.goto(`/e2e/fixtures/koala-levels.html?screen=${screen}&theme=${theme}`);
        await expect(page.getByTestId("koala-levels")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        if (screen === "upload") {
          const menus = page.getByTestId("koala-level-select");
          await expect(menus).toHaveCount(2);
          await expect(menus.nth(0)).toHaveText("Riservato");
          // A file nobody labelled starts from Privato.
          await expect(menus.nth(1)).toHaveText("Privato");
          await menus.nth(1).click();
          for (const name of ["Pubblico", "Privato", "Riservato"])
            await expect(page.getByRole("option", { name })).toBeVisible();
        } else {
          const level = page.getByTestId("koala-document-level");
          await expect(level.getByTestId("koala-level-select")).toHaveText("Riservato");
          await expect(
            level.getByText("Marta Bianchi l'ha cambiato da Privato a Riservato", { exact: false }),
          ).toBeVisible();
          await expect(
            level.getByText("Paolo Verdi ha scelto Privato al caricamento", { exact: false }),
          ).toBeVisible();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width,
        );
        if (process.env.KOALA_SCREENS_DIR)
          await page.screenshot({
            path: join(
              process.env.KOALA_SCREENS_DIR,
              `${screen === "upload" ? "caricamento" : "documento"}-${width}-${theme === "light" ? "chiaro" : "scuro"}.png`,
            ),
            fullPage: true,
          });
      });
