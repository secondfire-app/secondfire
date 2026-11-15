import { join } from "node:path";
import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"]) {
  test(`${theme} dense lesson labels avoid highlighted points and every other label`, async ({
    page,
  }) => {
    await page.goto(`/e2e/fixtures/memory.html?count=300&theme=${theme}`);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await page.evaluate(() => document.fonts.ready);
    const geometry = await page.locator(".memory-graph").evaluate((svg) => {
      const points = [...svg.querySelectorAll('g[role="button"]')].flatMap((group) => {
        const circle = group.querySelectorAll("circle")[1]!;
        if (getComputedStyle(circle).opacity !== "1") return [];
        return [
          {
            x: Number(circle.getAttribute("cx")),
            y: Number(circle.getAttribute("cy")),
            radius:
              Number(circle.getAttribute("r")) +
              (group.getAttribute("aria-pressed") === "true" ? 4.8 : 0),
          },
        ];
      });
      const labels = [...svg.querySelectorAll("text")].map((text) => ({
        title: text.textContent!,
        box: {
          x: text.getBBox().x,
          y: text.getBBox().y,
          width: text.getBBox().width,
          height: text.getBBox().height,
        },
      }));
      return { points, labels };
    });
    const lessons = geometry.labels.filter((label) => label.title.startsWith("Lezioni di"));
    expect(geometry.points.length).toBeGreaterThan(1);
    expect(lessons.length).toBeGreaterThan(0);
    for (const lesson of lessons) {
      const box = lesson.box;
      for (const point of geometry.points) {
        const distance = Math.hypot(
          Math.max(box.x - point.x, 0, point.x - box.x - box.width),
          Math.max(box.y - point.y, 0, point.y - box.y - box.height),
        );
        expect(distance - point.radius, lesson.title).toBeGreaterThanOrEqual(2.9);
      }
      for (const other of geometry.labels.filter((label) => label.title !== lesson.title)) {
        const target = other.box;
        const overlap =
          box.x < target.x + target.width + 3.9 &&
          box.x + box.width + 3.9 > target.x &&
          box.y < target.y + target.height + 3.9 &&
          box.y + box.height + 3.9 > target.y;
        expect(overlap, `${lesson.title} / ${other.title}`).toBe(false);
      }
    }
  });
  test(`${theme} map keeps the specified point and line contrast`, async ({ page }) => {
    const dark = theme === "dark";
    await page.goto(`/e2e/fixtures/memory.html?count=7&theme=${theme}`);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    const points = page.locator('.memory-graph g[role="button"] > circle:nth-of-type(2)');
    const opacities = () =>
      points.evaluateAll((nodes) =>
        [...new Set(nodes.map((node) => getComputedStyle(node).opacity))].sort(),
      );
    expect(await opacities()).toEqual([dark ? "0.5" : "0.38", "1"]);
    await page.locator(".memory-close").click();
    const lines = () =>
      page.locator(".memory-graph > line").evaluateAll((nodes) => {
        const context = document.createElement("canvas").getContext("2d")!;
        return nodes.map((node) => {
          const style = getComputedStyle(node);
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = style.stroke;
          context.fillRect(0, 0, 1, 1);
          const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
          return { rgb: [red, green, blue], alpha: (alpha! / 255) * Number(style.opacity) };
        });
      });
    for (const line of await lines()) {
      for (const channel of line.rgb)
        expect(Math.abs(channel! - (dark ? 245 : 28))).toBeLessThanOrEqual(5);
      expect(line.alpha).toBeCloseTo((dark ? 56 : 31) / 255, 2);
    }
    await page.locator(".memory-legend button").filter({ hasText: "Amministrazione" }).click();
    expect(await opacities()).toEqual([dark ? "0.32" : "0.15", "1"]);
    await expect(page.locator(".memory-legend .dimmed .memory-dot").first()).toHaveCSS(
      "opacity",
      dark ? "0.5" : "0.38",
    );
    const filtered = await lines();
    expect(filtered.some((line) => Math.abs(line.alpha - (dark ? 0.4 : 61 / 255)) < 0.005)).toBe(
      true,
    );
    expect(
      filtered.some((line) => Math.abs(line.alpha - (dark ? 26 / 255 : (31 / 255) * 0.3)) < 0.005),
    ).toBe(true);
    for (const line of filtered)
      expect(line.alpha).toBeGreaterThanOrEqual(dark ? 26 / 255 : (31 / 255) * 0.3);
    if (dark && process.env.MEMORY_EVIDENCE_DIR)
      await page.screenshot({
        path: join(process.env.MEMORY_EVIDENCE_DIR, "mappa-scura-agente.png"),
      });
  });
}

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
  expect(await longest()).toBeLessThanOrEqual(260.001);
  await page.getByRole("button", { name: "Avvicina", exact: true }).click();
  await page.getByRole("button", { name: "Mostra tutto", exact: true }).click();
  expect(await longest()).toBeLessThanOrEqual(260.001);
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

test("seven sheets keep labels near their own points and show every label for an agent with three sheets", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/memory.html?count=7");
  await page.getByRole("button", { name: "Mappa", exact: true }).click();
  await page.locator(".memory-close").click();
  const geometry = await page.locator(".memory-graph").evaluate((svg) => {
    const points = [...svg.querySelectorAll('g[role="button"]')].map((group) => {
      const circle = group.querySelectorAll("circle")[1]!;
      return {
        x: Number(circle.getAttribute("cx")),
        y: Number(circle.getAttribute("cy")),
        agent: circle.getAttribute("fill"),
      };
    });
    const edges = [...svg.querySelectorAll(":scope > line")].map((line) => {
      const from = points.find(
        (point) =>
          point.x === Number(line.getAttribute("x1")) &&
          point.y === Number(line.getAttribute("y1")),
      )!;
      const to = points.find(
        (point) =>
          point.x === Number(line.getAttribute("x2")) &&
          point.y === Number(line.getAttribute("y2")),
      )!;
      return { local: from.agent === to.agent, length: Math.hypot(from.x - to.x, from.y - to.y) };
    });
    const gaps = points.flatMap((from, i) =>
      points.slice(i + 1).map((to) => Math.hypot(from.x - to.x, from.y - to.y)),
    );
    return { edges, minimum: Math.min(...gaps) };
  });
  for (const edge of geometry.edges) {
    expect(edge.length).toBeLessThanOrEqual(edge.local ? 110 : 260);
    if (edge.local) expect(edge.length).toBeGreaterThanOrEqual(80);
  }
  expect(geometry.minimum).toBeGreaterThanOrEqual(60);
  if (process.env.MEMORY_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, "mappa-7.png") });
  await page.locator(".memory-legend button").filter({ hasText: "Amministrazione" }).click();
  await expect(page.locator(".memory-graph text")).toHaveCount(3);
  await expect(page.locator(".memory-graph text")).toHaveText([
    "Cliente Officine Verdi",
    "Fatture aperte",
    "Lezioni di Amministrazione",
  ]);
  await page.evaluate(() => document.fonts.ready);
  const labels = await page.locator(".memory-graph").evaluate((svg) => {
    const points = [...svg.querySelectorAll('g[role="button"]')].map((group) => {
      const circle = group.querySelectorAll("circle")[1]!;
      return {
        x: Number(circle.getAttribute("cx")),
        y: Number(circle.getAttribute("cy")),
        radius: Number(circle.getAttribute("r")),
      };
    });
    return [...svg.querySelectorAll("text")].map((text) => {
      const box = text.getBBox();
      const circle = text.parentElement!.querySelectorAll("circle")[1]!;
      const own = {
        x: Number(circle.getAttribute("cx")),
        y: Number(circle.getAttribute("cy")),
        radius: Number(circle.getAttribute("r")),
      };
      const clearance = (point: typeof own) =>
        Math.hypot(
          Math.max(box.x - point.x, 0, point.x - box.x - box.width),
          Math.max(box.y - point.y, 0, point.y - box.y - box.height),
        ) - point.radius;
      return { title: text.textContent, ownGap: clearance(own), gaps: points.map(clearance) };
    });
  });
  for (const label of labels) {
    expect(Math.min(...label.gaps), label.title!).toBeGreaterThanOrEqual(2.9);
    expect(label.ownGap, label.title!).toBeGreaterThanOrEqual(5.9);
    expect(label.ownGap, label.title!).toBeLessThanOrEqual(7.1);
  }
  if (process.env.MEMORY_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, "mappa-7-filtro.png") });
});
