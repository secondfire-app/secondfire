import { expect, test } from "@playwright/test";
import type { ResolvedAppearance } from "@secondfire/ui-tokens";

// The demo is a fixed dark illustration in either browser appearance.
test.use({ reducedMotion: "reduce" });

for (const language of ["it", "en"]) {
  for (const [device, width, height] of [
    ["desktop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test(`Secondfire ${language} on ${device}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await page.goto(language === "it" ? "/" : "/en/");
      await page.locator(".deskcontent h3").waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const colorScheme of ["light", "dark"] satisfies ResolvedAppearance[]) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
        await expect(page.locator(".deskcontent h3 span")).toBeInViewport({ ratio: 1 });
        await expect(page.locator(".deskbar small")).toBeInViewport({ ratio: 1 });
        const fits = await page
          .locator(".deskcontent h3")
          .evaluate((heading) =>
            Array.from(heading.querySelectorAll("span")).every(
              (item) =>
                item.scrollWidth <= item.clientWidth + 1 ||
                getComputedStyle(item).display === "inline",
            ),
          );
        expect(fits).toBe(true);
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
