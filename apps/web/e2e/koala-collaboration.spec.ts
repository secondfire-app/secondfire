import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Koala fork, memoria fase 5: every «Approvazioni» screen at a phone's width and a desktop's,
// light and dark. Nothing spills sideways; the coloured koala of each agent is drawn.
const screens = ["requests", "procedures", "lessons", "outcomes", "events"] as const;
for (const width of [393, 1280])
  for (const theme of ["light", "dark"] as const)
    for (const screen of screens)
      test(`${screen} at ${width}, ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 393 ? 852 : 900 });
        await page.goto(`/e2e/fixtures/koala-collaboration.html?screen=${screen}&theme=${theme}`);
        const main = page.getByTestId("koala-collaboration");
        await expect(main).toBeVisible();
        await expect(page.getByRole("heading", { name: "Approvazioni" })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        if (screen === "requests" || screen === "outcomes")
          await expect(main.getByTestId("koala-agent").first()).toBeVisible();
        if (screen === "requests") {
          // Plain words and the short code; the tool's technical name stays in the details.
          await expect(
            main.getByText("Lia vuole inviare un'email", { exact: false }),
          ).toBeVisible();
          await expect(main.getByText("«sì 4KX9P2»", { exact: false })).toBeVisible();
          await expect(main.getByText("gmail_send_email")).toBeHidden();
        }
        if (screen === "procedures")
          await expect(main.getByText("Torna a questa versione").first()).toBeVisible();
        if (screen === "lessons") await expect(main.getByRole("note").first()).toBeVisible();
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
