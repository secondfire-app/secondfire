import { expect, test } from "@playwright/test";

test.describe("Memory desktop regression", () => {
  test.use({ viewport: { width: 1440, height: 1050 }, isMobile: false, hasTouch: false });
  test("memory sheets edit inline, keep links and selection, and create from empty", async ({
    page,
  }) => {
    await page.goto("/e2e/fixtures/memory.html");
    await expect(page.getByRole("heading", { name: "Memoria", exact: true })).toBeVisible();
    await expect(page.locator(".memory-reader .memory-title-row h2")).toHaveText(
      "Lezioni di Legale",
    );
    await page.getByRole("button", { name: "Modifica", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Testo del foglio" })
      .fill("# Lezioni aggiornate\n\nUna modifica inventata.");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.locator(".memory-reader .memory-title-row h2")).toHaveText(
      "Lezioni aggiornate",
    );
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await expect(page.locator(".memory-detail .memory-title-row h2")).toHaveText(
      "Lezioni aggiornate",
    );
    await page.getByRole("button", { name: "Apri il foglio", exact: true }).click();
    await expect(page.locator(".memory-reader .memory-title-row h2")).toHaveText(
      "Lezioni aggiornate",
    );
    await page.goto("/e2e/fixtures/memory.html?count=0");
    await page.getByRole("button", { name: "Scrivi il primo foglio" }).click();
    await page.getByRole("textbox", { name: "Cartella e nome del foglio" }).fill("Legale/primo.md");
    await page
      .getByRole("textbox", { name: "Testo del foglio" })
      .fill("# Primo foglio\n\nContenuto inventato.");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.locator(".memory-reader .memory-title-row h2")).toHaveText("Primo foglio");
    await expect(page.locator(".memory-origin")).toContainText("Marta Bianchi");
  });
});

for (const theme of ["light", "dark"]) {
  test.describe(`Desktop neural map ${theme}`, () => {
    test.use({ viewport: { width: 1440, height: 1050 }, isMobile: false, hasTouch: false });
    test("retains keyboard selection, agent filtering, search and desktop controls", async ({
      page,
    }) => {
      await page.goto(`/e2e/fixtures/memory.html?count=300&theme=${theme}`);
      await page.getByRole("button", { name: "Mappa", exact: true }).click();
      await page.waitForTimeout(600);
      await expect(page.locator(".memory-node")).toHaveCount(300);
      await expect(page.locator(".memory-cloud")).toHaveCount(0);
      await expect(page.locator('.memory-node[data-lit="false"]').first()).toHaveCSS(
        "opacity",
        theme === "dark" ? "0.5" : "0.38",
      );
      await page.locator(".memory-close").click();
      const before = await page.locator(".memory-world").getAttribute("transform");
      await page.locator(".memory-legend button").filter({ hasText: "Legale" }).click();
      await expect(page.locator('.memory-node[data-lit="true"]')).toHaveCount(100);
      expect(await page.locator(".memory-world").getAttribute("transform")).toBe(before);
      await page.getByRole("button", { name: "Avvicina", exact: true }).click();
      expect(await page.locator(".memory-world").getAttribute("transform")).not.toBe(before);
      await page.getByRole("button", { name: "Mostra tutto", exact: true }).click();
      await page.waitForTimeout(300);
      await page.getByRole("textbox", { name: "Cerca nella mappa" }).fill("Accordo inventato 101");
      await page.locator(".memory-search-results button").first().click();
      await expect(page.locator(".memory-detail .memory-title-row h2")).toHaveText(
        "Accordo inventato 101",
      );
      await expect(page.getByRole("textbox", { name: "Cerca nella mappa" })).toHaveValue(
        "Accordo inventato 101",
      );
      await page.getByRole("button", { name: "Cancella ricerca" }).click();
      await page.locator('.memory-node[aria-label="Lezioni di Legale"]').press("Enter");
      await expect(page.locator(".memory-detail .memory-title-row h2")).toHaveText(
        "Lezioni di Legale",
      );
      await expect(page.getByRole("button", { name: "Apri il foglio", exact: true })).toBeVisible();
    });
  });
}
