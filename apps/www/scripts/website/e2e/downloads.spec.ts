import { expect, test } from "@playwright/test";
import { downloads } from "../../../src/website/downloads";

for (const javaScriptEnabled of [true, false]) {
  test.describe(`Downloads with JavaScript ${javaScriptEnabled ? "on" : "off"}`, () => {
    test.use({ javaScriptEnabled, viewport: { width: 320, height: 640 } });

    test("keyboard navigation keeps the section across languages and exposes only public links", async ({
      page,
    }) => {
      await page.goto("/");
      const link = page.locator('.links a[href="/download/"]');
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
        await expect(page.locator(".links [aria-current]")).toHaveAttribute(
          "href",
          language === "it" ? "/download/" : "/en/download/",
        );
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
        if (language === "it") await page.locator('.language a[lang="en"]').press("Enter");
      }
      await page.locator(".brand").press("Enter");
      await expect(page).toHaveURL(/\/en\/$/);
    });
  });
}
