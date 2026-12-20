import { expect, test } from "@playwright/test";
import type { ResolvedAppearance } from "@rakazo/ui-tokens";

// Capture the same pending approval before any visitor interaction.
test.use({ reducedMotion: "reduce" });

for (const language of ["it", "en"]) {
  for (const [device, width, height] of [
    ["desktop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test(`Secondfire ${language} on ${device}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await page.goto(language === "it" ? "/" : "/en/");
      await page.locator(".theatre:enabled .decision").waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const colorScheme of ["light", "dark"] satisfies ResolvedAppearance[]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await expect(page.locator(".decision button").last()).toBeInViewport({ ratio: 1 });
        await page.evaluate(() =>
          Promise.all(
            Array.from(document.images, (image) => {
              image.loading = "eager";
              return image.decode();
            }),
          ),
        );
        const name = `marketing-homepage-${language}-${device}${colorScheme === "dark" ? "-dark" : ""}`;
        const path = info.outputPath(`${name}.png`);
        await page.screenshot({ path, fullPage: true, animations: "disabled", scale: "css" });
        await info.attach(name, { path, contentType: "image/png" });
      }
    });
  }
}
