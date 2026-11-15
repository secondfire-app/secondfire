import { join } from "node:path";
import { expect, test } from "@playwright/test";

test("memory sheets edit inline, keep links and selection, and create from empty", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/memory.html");
  await expect(page.getByRole("heading", { name: "Memoria", exact: true })).toBeVisible();
  await expect(page.locator(".memory-reader .memory-title-row h2")).toHaveText("Lezioni di Legale");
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

test("300 sheets stay still, filter by agent, zoom and find a sheet", async ({ page }) => {
  await page.goto("/e2e/fixtures/memory.html?count=300");
  await page.getByRole("button", { name: "Mappa", exact: true }).click();
  await expect(page.locator(".memory-graph g[role=button]")).toHaveCount(300);
  const positions = () =>
    page
      .locator(".memory-graph g[role=button] > circle:first-of-type")
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.getAttribute("cx"), node.getAttribute("cy")]),
      );
  await page.locator(".memory-close").click();
  const before = await positions();
  await expect(page.locator('.memory-graph g[aria-label^="Lezioni di"] text')).toHaveCount(3);
  if (process.env.MEMORY_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, "mappa-300.png") });
  await page.locator(".memory-legend button").filter({ hasText: "Legale" }).click();
  await expect(page.locator(".memory-legend [aria-pressed=true]")).toContainText("Legale");
  expect(await positions()).toEqual(before);
  await page.getByRole("button", { name: "Avvicina", exact: true }).click();
  expect(await positions()).not.toEqual(before);
  await page.getByRole("textbox", { name: "Cerca nella mappa" }).fill("Accordo inventato 101");
  await page.locator(".memory-search-results button").first().click();
  await expect(page.locator(".memory-detail .memory-title-row h2")).toHaveText(
    "Accordo inventato 101",
  );
  await expect(page.locator(".memory-legend [aria-pressed=true]")).toHaveCount(0);
});

test("narrow screens show a list then a sheet without the map or horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/e2e/fixtures/memory.html");
  await expect(page.locator(".memory-tree")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mappa", exact: true })).not.toBeVisible();
  await page.locator(".memory-tree-sheet").first().click();
  await expect(page.locator(".memory-tree")).not.toBeVisible();
  await expect(page.locator(".memory-reader .memory-title-row h2")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole("button", { name: "Fogli", exact: true }).click();
  await expect(page.locator(".memory-tree")).toBeVisible();
});

test("memory agent names, lesson labels, map typography and compact fit match the drawing", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/memory.html?count=6");
  await expect(page.locator(".memory-folder").filter({ hasText: "Amministrazione" })).toBeVisible();
  await expect(page.locator(".memory-breadcrumb")).toHaveText("Legale");
  await expect(page.locator(".memory-origin")).toContainText("Legale");
  await expect(page.locator(".memory-related .memory-neighbor small").first()).toHaveText(
    /Legale|Amministrazione/,
  );
  await expect(page.locator(".memory-tree .memory-search-field svg")).toBeVisible();
  if (process.env.MEMORY_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, "fogli.png") });
  await page.getByRole("button", { name: "Mappa", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Cerca nella mappa" })).toBeVisible();
  await expect(page.locator(".memory-map-search .memory-search-field svg")).toBeVisible();
  const lessonLabels = page.locator('.memory-graph g[aria-label^="Lezioni di"] text');
  await expect(lessonLabels).toHaveCount(3);
  const text = page.locator(".memory-graph text.selected");
  await expect(text).toHaveCSS("font-size", "13px");
  await expect(text).toHaveCSS("font-weight", "600");
  await expect(text).toHaveCSS("paint-order", "stroke");
  await expect(text).toHaveCSS("stroke-width", "4px");
  await expect(text).toHaveCSS("stroke-linejoin", "round");
  await page.evaluate(() => document.fonts.ready);
  expect(await text.evaluate((node) => getComputedStyle(node).fontFamily)).toContain("Inter");
  expect(await page.evaluate(() => document.fonts.check('13px "Koala Memory Inter"'))).toBe(true);
  const longest = () =>
    page
      .locator(".memory-graph > line")
      .evaluateAll((lines) =>
        Math.max(
          ...lines.map((line) =>
            Math.hypot(
              Number(line.getAttribute("x1")) - Number(line.getAttribute("x2")),
              Number(line.getAttribute("y1")) - Number(line.getAttribute("y2")),
            ),
          ),
        ),
      );
  expect(await longest()).toBeLessThanOrEqual(200.001);
  await page.getByRole("button", { name: "Avvicina", exact: true }).click();
  await page.getByRole("button", { name: "Mostra tutto", exact: true }).click();
  expect(await longest()).toBeLessThanOrEqual(200.001);
  await expect(lessonLabels).toHaveCount(3);
  if (process.env.MEMORY_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, "mappa-6.png") });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  const map = page.locator(".memory-map");
  await expect(map).toHaveCSS("background-color", "rgb(18, 18, 18)");
  await expect(text).toHaveCSS("stroke", "rgb(18, 18, 18)");
  await expect(text).toHaveCSS("fill", "rgb(245, 245, 245)");
  if (process.env.MEMORY_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, "mappa-6-scura.png") });
});
