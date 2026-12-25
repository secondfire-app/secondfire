import { expect, test } from "@playwright/test";
import { downloads } from "../../../src/website/downloads";

for (const javaScriptEnabled of [true, false]) {
  test.describe(`Downloads with JavaScript ${javaScriptEnabled ? "on" : "off"}`, () => {
    test.use({ javaScriptEnabled, viewport: { width: 320, height: 640 } });

    test("keyboard navigation keeps the section across languages and exposes only public links", async ({
      page,
    }) => {
      await page.goto("/");
      const menu = page.locator(".mast .toggle");
      const links = page.locator(javaScriptEnabled ? "#mobile-menu" : ".mast .links");
      if (javaScriptEnabled) await menu.press("Enter");
      const link = links.locator('a[href="/download/"]');
      await expect(link).toBeVisible();
      await link.press("Enter");
      await expect(page).toHaveURL(/\/download\/$/);
      await page.keyboard.press("Tab");
      await expect(page.locator(".skip")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("#downloads")).toBeFocused();

      const entries = [...downloads.desktop, ...downloads.mobile];
      for (const language of ["it", "en"]) {
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        await expect(page.getByRole("main")).toHaveCount(1);
        if (javaScriptEnabled) await menu.press("Enter");
        await expect(links.locator("[aria-current]")).toHaveAttribute(
          "href",
          language === "it" ? "/download/" : "/en/download/",
        );
        if (javaScriptEnabled) await page.keyboard.press("Escape");
        const rows = page.getByRole("listitem");
        await expect(rows).toHaveCount(entries.length);
        for (const [index, entry] of entries.entries()) {
          const row = rows.nth(index);
          await expect(row).toContainText(entry.label);
          if (entry.status === "public") {
            await expect(row.getByRole("link")).toHaveAttribute("href", entry.href);
          } else {
            await expect(row.locator("a, button")).toHaveCount(0);
          }
        }
        if (language === "it") {
          if (javaScriptEnabled) await menu.press("Enter");
          await links.locator('a[lang="en"]').press("Enter");
        }
      }
      await page.locator(".mast .word").press("Enter");
      await expect(page).toHaveURL(/\/en\/$/);
    });
  });
}

test("the menu opens and closes before the page's scripts arrive", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/*", (route) =>
    route.request().resourceType() === "script" ? route.abort() : route.continue(),
  );
  await page.goto("/download/");
  const menu = page.locator(".mast .toggle");
  await menu.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeFocused();
  await menu.press("Enter");
  await page.locator('#mobile-menu a[lang="en"]').press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
