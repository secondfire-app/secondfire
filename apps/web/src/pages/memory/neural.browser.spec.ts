import { expect, test } from "@playwright/test";
import { openMemoryShell } from "./neural-browser-fixture";

test.describe("Neural memory", () => {
  // Run with the isolated memory browser config; every response is invented.
  test.use({
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  for (const distance of [6, 14])
    test(`touch drift of ${distance}px ${distance === 6 ? "selects the point" : "pans the map"}`, async ({
      page,
    }) => {
      await openMemoryShell(page);
      await page.getByRole("button", { name: "Mappa", exact: true }).click();
      await page.waitForTimeout(600);
      const node = page.locator('.memory-node[aria-label="Cliente Officine Rossi"] .memory-point');
      const box = (await node.boundingBox())!;
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      const before = await page.locator(".memory-world").getAttribute("transform");
      const client = await page.context().newCDPSession(page);
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y, id: 1 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + distance, y, id: 1 }],
      });
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      if (distance === 6) {
        await expect(page.locator(".memory-bottom-sheet h2")).toHaveText("Cliente Officine Rossi");
      } else {
        await expect(page.locator(".memory-bottom-sheet")).toHaveCount(0);
        expect(await page.locator(".memory-world").getAttribute("transform")).not.toBe(before);
      }
      await client.detach();
    });
  test("mouse drift of 6px still pans instead of selecting", async ({ page }) => {
    await openMemoryShell(page);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await page.waitForTimeout(600);
    const box = (await page
      .locator('.memory-node[aria-label="Cliente Officine Rossi"] .memory-point')
      .boundingBox())!;
    const before = await page.locator(".memory-world").getAttribute("transform");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 6, box.y + box.height / 2);
    await page.mouse.up();
    await expect(page.locator(".memory-bottom-sheet")).toHaveCount(0);
    expect(await page.locator(".memory-world").getAttribute("transform")).not.toBe(before);
  });
  for (const width of [360, 375, 393])
    test(`all memory text fields measure 16px at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 852 });
      await openMemoryShell(page);
      await expect(page.getByRole("textbox", { name: "Cerca nei fogli" })).toHaveCSS(
        "font-size",
        "16px",
      );
      await page.getByRole("button", { name: "Mappa", exact: true }).click();
      await expect(page.getByRole("textbox", { name: "Cerca nella mappa" })).toHaveCSS(
        "font-size",
        "16px",
      );
      await expect(page.locator(".memory-legend button").first()).toHaveCSS(
        "touch-action",
        "manipulation",
      );
      await expect(page.locator(".memory-zoom button")).toHaveCSS("touch-action", "manipulation");
      await page.unrouteAll({ behavior: "wait" });
      await openMemoryShell(page, 0);
      await page.getByRole("button", { name: "Scrivi il primo foglio" }).click();
      await expect(page.getByRole("textbox", { name: "Cartella e nome del foglio" })).toHaveCSS(
        "font-size",
        "16px",
      );
      await expect(page.getByRole("textbox", { name: "Testo del foglio" })).toHaveCSS(
        "font-size",
        "16px",
      );
    });
  test("phone map supports touch, pan, pinch, search and an accessible sheet", async ({ page }) => {
    const { requests } = await openMemoryShell(page);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    const map = page.locator(".memory-map");
    await expect(map).toBeVisible();
    await expect(page.locator(".memory-graph")).toHaveCSS("touch-action", "none");
    await page.waitForTimeout(600);
    const client = await page.context().newCDPSession(page);
    const box = (await map.boundingBox())!;
    const point = (x: number, y: number, id = 1) => ({ x, y: y + box.y, id });
    const transform = () => page.locator(".memory-world").getAttribute("transform");
    const start = await transform();
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point(190, 300)],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point(240, 330)],
    });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(transform).not.toBe(start);
    const moved = await transform();
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point(140, 320), point(240, 320, 2)],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point(100, 320), point(280, 320, 2)],
    });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(transform).not.toBe(moved);
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
    const listCalls = requests.filter((method) => method === "memorySheets/list").length;
    await page.getByRole("textbox", { name: "Cerca nella mappa" }).fill("Cliente Officine Rossi");
    await page.waitForTimeout(250);
    expect(requests.filter((method) => method === "memorySheets/list")).toHaveLength(listCalls);
    await expect(page.locator('.memory-node[data-lit="true"]')).toHaveCount(1);
    await page.getByRole("button", { name: "Cancella ricerca" }).click();
    await page.getByRole("button", { name: "Mostra tutto", exact: true }).click();
    await page.waitForTimeout(300);
    const node = page
      .locator(".memory-node")
      .filter({ has: page.locator("title", { hasText: "Cliente Officine Rossi" }) });
    const position = await node.locator(".memory-point").boundingBox();
    await page.touchscreen.tap(
      position!.x + position!.width / 2,
      position!.y + position!.height / 2,
    );
    await expect(page.locator(".memory-bottom-sheet")).toBeVisible();
    await expect(page.locator('.memory-bottom-sheet [aria-live="polite"]')).toContainText(
      "Cliente Officine Rossi",
    );
    await expect(page.locator('.memory-node[data-lit="false"]').first()).toHaveCSS(
      "opacity",
      "0.38",
    );
    await page.getByRole("button", { name: "Apri il foglio", exact: true }).click();
    await expect(page.locator(".memory-reader")).toBeVisible();
  });
  test("reduced motion skips entrance and halo animations", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openMemoryShell(page);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await expect(page.locator(".memory-map")).toHaveAttribute("data-reduced-motion", "true");
    expect(
      await page
        .locator(".memory-map")
        .evaluate(
          (element) =>
            element
              .getAnimations({ subtree: true })
              .filter(
                (animation) =>
                  animation.playState === "running" &&
                  !(
                    animation instanceof CSSAnimation && animation.animationName === "memory-appear"
                  ),
              ).length,
        ),
    ).toBe(0);
  });

  test("captures the fifteen reference states in the real shell and eight agents", async ({
    page,
  }) => {
    test.skip(
      !process.env.MEMORY_EVIDENCE_DIR,
      "Screenshots are captured in the isolated evidence run.",
    );
    test.setTimeout(180_000);
    const { mkdir } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const output = process.env.MEMORY_EVIDENCE_DIR!;
    await mkdir(output, { recursive: true });
    const scenes = [
      ["01-telefono-molti-fogli", 393, 60, false, "light"],
      ["02-telefono-nodo-scelto", 393, 60, true, "light"],
      ["03-telefono-ricerca", 393, 60, false, "light"],
      ["04-telefono-pochi-fogli", 393, 8, false, "light"],
      ["05-telefono-un-foglio", 393, 1, false, "light"],
      ["06-telefono-vuota", 393, 0, false, "light"],
      ["07-scuro-molti-fogli", 393, 60, false, "dark"],
      ["08-scuro-nodo-scelto", 393, 60, true, "dark"],
      ["09-telefono-375-nodo-scelto", 375, 60, true, "light"],
      ["10-telefono-360-molti-fogli", 360, 60, false, "light"],
      ["11-telefono-360-nodo-scelto", 360, 60, true, "light"],
      ["12-largo-nodo-scelto", 1440, 42, true, "light"],
      ["13-largo-trecento-fogli", 1440, 300, false, "light"],
      ["14-largo-scuro-nodo-scelto", 1440, 42, true, "dark"],
      ["15-telefono-ingrandita", 393, 60, false, "light"],
      ["16-telefono-otto-agenti", 393, 60, false, "light"],
    ] as const;
    for (const [name, width, count, selected, theme] of scenes) {
      await page.unrouteAll({ behavior: "wait" });
      await page.setViewportSize({ width, height: width > 700 ? 1050 : 852 });
      await openMemoryShell(page, count, name.startsWith("16") ? 8 : 3, theme);
      await expect(page.getByRole("heading", { name: "Memoria", exact: true })).toBeVisible();
      if (count) {
        await page.getByRole("button", { name: "Mappa", exact: true }).click();
        if (width > 700) await page.locator(".memory-close").click();
        await page.waitForTimeout(650);
        if (selected)
          await page.locator('.memory-node[aria-label="Cliente Officine Rossi"]').press("Enter");
        if (name.startsWith("03"))
          await page.getByRole("textbox", { name: "Cerca nella mappa" }).fill("cliente");
        if (name.startsWith("15")) {
          const box = (await page.locator(".memory-map").boundingBox())!;
          const client = await page.context().newCDPSession(page);
          await client.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [
              { x: 140, y: box.y + 300, id: 1 },
              { x: 240, y: box.y + 300, id: 2 },
            ],
          });
          await client.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [
              { x: 70, y: box.y + 300, id: 1 },
              { x: 310, y: box.y + 300, id: 2 },
            ],
          });
          await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await client.detach();
        }
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(350);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: join(output, `vero-${name}.png`) });
    }
  });

  for (const total of [60, 150, 300])
    test(`${total} sheets pan smoothly at 4x CPU without changing layout coordinates`, async ({
      page,
    }) => {
      test.skip(
        !process.env.MEMORY_EVIDENCE_DIR,
        "Performance is measured in the isolated Chrome run.",
      );
      const { writeFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      const client = await page.context().newCDPSession(page);
      await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await openMemoryShell(page, total);
      await page.getByRole("button", { name: "Mappa", exact: true }).click();
      await page.waitForTimeout(700);
      await expect(page.locator(".memory-cloud")).toHaveCount(total > 150 ? 0 : 3);
      const coords = () =>
        page
          .locator(".memory-point")
          .evaluateAll((nodes) =>
            nodes.map((node) => [node.getAttribute("cx"), node.getAttribute("cy")]),
          );
      const before = await coords();
      const box = (await page.locator(".memory-map").boundingBox())!;
      await client.send("Performance.enable");
      const metricsBefore = await client.send("Performance.getMetrics");
      await page.evaluate(() => {
        const sample = {
          frames: [] as number[],
          tasks: [] as number[],
          running: true,
          last: performance.now(),
        };
        Object.assign(window, { memorySample: sample });
        new PerformanceObserver((list) =>
          sample.tasks.push(...list.getEntries().map((entry) => entry.duration)),
        ).observe({ type: "longtask" });
        const frame = (time: number) => {
          sample.frames.push(time - sample.last);
          sample.last = time;
          if (sample.running) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: 180, y: box.y + 300, id: 1 }],
      });
      for (let i = 0; i < 120; i++) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: 180 + Math.sin(i / 15) * 90, y: box.y + 300 + Math.cos(i / 15) * 60, id: 1 },
          ],
        });
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const sample = await page.evaluate(() => {
        const sample = (
          window as unknown as {
            memorySample: { frames: number[]; tasks: number[]; running: boolean };
          }
        ).memorySample;
        sample.running = false;
        return sample;
      });
      const metricsAfter = await client.send("Performance.getMetrics");
      const sorted = sample.frames.slice(2).sort((a, b) => a - b);
      const metrics = Object.fromEntries(
        metricsAfter.metrics.map(({ name, value }) => [
          name,
          value - (metricsBefore.metrics.find((metric) => metric.name === name)?.value ?? 0),
        ]),
      );
      const report = {
        count: total,
        browser: page.context().browser()!.version(),
        deviceScaleFactor: 2,
        cpuSlowdown: 4,
        viewport: { width: 393, height: 852 },
        frames: sorted.length,
        medianMs: sorted[Math.floor(sorted.length * 0.5)],
        p95Ms: sorted[Math.floor(sorted.length * 0.95)],
        over50ms: sorted.filter((time) => time > 50).length,
        longTasks: sample.tasks,
        metrics,
      };
      await writeFile(
        join(
          process.env.MEMORY_EVIDENCE_DIR!,
          total === 300 ? "performance.json" : `performance-${total}.json`,
        ),
        JSON.stringify(report, null, 2),
      );
      expect(await coords()).toEqual(before);
      expect(report.p95Ms).toBeLessThan(34);
      await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    });

  test("labels avoid each other and controls at fit and 1.6x", async ({ page }) => {
    await openMemoryShell(page, 60);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await page.waitForTimeout(600);
    for (const zoom of [1, 1.6]) {
      if (zoom > 1) {
        const client = await page.context().newCDPSession(page);
        const box = (await page.locator(".memory-map").boundingBox())!;
        await client.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [
            { x: 140, y: box.y + 300, id: 1 },
            { x: 240, y: box.y + 300, id: 2 },
          ],
        });
        await client.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: 110, y: box.y + 300, id: 1 },
            { x: 270, y: box.y + 300, id: 2 },
          ],
        });
        await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await page.waitForTimeout(300);
        await client.detach();
      }
      const boxes = await page.locator(".memory-map").evaluate((map) => {
        const rect = (element: Element) => {
          const box = element.getBoundingClientRect();
          return { x: box.x, y: box.y, right: box.right, bottom: box.bottom };
        };
        return {
          labels: [...map.querySelectorAll(".memory-label-layer > text, .memory-agent-name")].map(
            rect,
          ),
          controls: [
            ...map.querySelectorAll(".memory-map-search, .memory-legend, .memory-zoom"),
          ].map(rect),
        };
      });
      expect(boxes.labels.length).toBeGreaterThan(0);
      boxes.labels.forEach((label, index) => {
        for (const other of [...boxes.labels.slice(index + 1), ...boxes.controls]) {
          expect(
            label.x < other.right &&
              label.right > other.x &&
              label.y < other.bottom &&
              label.bottom > other.y,
          ).toBe(false);
        }
      });
    }
  });

  test("phone agent filter toggles, empty search dims all nodes, and empty memory creates inline", async ({
    page,
  }) => {
    await openMemoryShell(page, 8);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await page.waitForTimeout(600);
    const before = await page.locator(".memory-world").getAttribute("transform");
    const agent = page.locator(".memory-legend button").filter({ hasText: "Legale" });
    await agent.click();
    await expect(page.locator('.memory-node[data-lit="true"]')).toHaveCount(4);
    expect(await page.locator(".memory-world").getAttribute("transform")).toBe(before);
    await agent.click();
    await expect(page.locator('.memory-node[data-lit="true"]')).toHaveCount(8);
    await page.getByRole("textbox", { name: "Cerca nella mappa" }).fill("inesistente");
    await expect(page.locator('.memory-node[data-lit="true"]')).toHaveCount(0);
    await expect(page.getByText("Nessun foglio con questo nome.")).toBeVisible();
    await page.unrouteAll({ behavior: "wait" });
    await openMemoryShell(page, 0);
    await expect(page.getByRole("button", { name: "Mappa", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Scrivi il primo foglio" }).click();
    await expect(page.getByRole("textbox", { name: "Testo del foglio" })).toBeVisible();
  });

  test("selection leaves labels above the sheet, exposes circular keyboard focus and dismisses by dragging", async ({
    page,
  }) => {
    await openMemoryShell(page, 60);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await page.waitForTimeout(600);
    const node = page.locator('.memory-node[aria-label="Cliente Officine Rossi"]');
    await node.press("Enter");
    await page.waitForTimeout(350);
    await expect(node).toHaveCSS("outline-style", "none");
    await expect(node.locator(".memory-point")).toHaveCSS("stroke-width", "2px");
    const sheet = (await page.locator(".memory-bottom-sheet").boundingBox())!;
    const bottoms = await page
      .locator(".memory-label-layer > text")
      .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().bottom));
    for (const bottom of bottoms) expect(bottom).toBeLessThanOrEqual(sheet.y - 3);
    const client = await page.context().newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: 196, y: sheet.y + 12, id: 1 }],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 196, y: sheet.y + 100, id: 1 }],
    });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator(".memory-bottom-sheet")).toHaveCount(0);
    const transform = await page.locator(".memory-world").getAttribute("transform");
    const map = (await page.locator(".memory-map").boundingBox())!;
    await page.touchscreen.tap(20, map.y + 75);
    await page.touchscreen.tap(20, map.y + 75);
    await expect
      .poll(() => page.locator(".memory-world").getAttribute("transform"))
      .not.toBe(transform);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: 20, y: map.y + 75, id: 1 }],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 100, y: map.y + 75, id: 1 }],
    });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator("main:has(.memory-page)")).not.toHaveAttribute("inert");
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  });

  test("eight agent filters remain visible and clear of the fitted points", async ({ page }) => {
    await openMemoryShell(page, 60, 8);
    await page.getByRole("button", { name: "Mappa", exact: true }).click();
    await page.waitForTimeout(600);
    const buttons = page.locator(".memory-legend button");
    await expect(buttons).toHaveCount(8);
    for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
    const top = (await page.locator(".memory-legend").boundingBox())!.y;
    const bottoms = await page
      .locator(".memory-point")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().bottom));
    expect(Math.max(...bottoms)).toBeLessThan(top);
  });
  test("reviewed search and lesson names avoid lit points in the real shell", async ({ page }) => {
    const { join } = await import("node:path");
    const { writeFile } = await import("node:fs/promises");
    const evidence = [];
    const scenes = [
      ["03-telefono-ricerca", 393, 60, "light", true, false],
      ["03-scuro-telefono-ricerca", 393, 60, "dark", true, false],
      ["13-largo-trecento-fogli", 1440, 300, "light", false, false],
      ["12-largo-nodo-scelto", 1440, 42, "light", false, true],
    ] as const;
    for (const [name, width, count, theme, searching, selected] of scenes) {
      await page.unrouteAll({ behavior: "wait" });
      await page.setViewportSize({ width, height: width > 700 ? 1050 : 852 });
      await openMemoryShell(page, count, 3, theme);
      await page.getByRole("button", { name: "Mappa", exact: true }).click();
      if (width > 700) await page.locator(".memory-close").click();
      await page.waitForTimeout(600);
      if (searching) await page.getByRole("textbox", { name: "Cerca nella mappa" }).fill("cliente");
      if (selected)
        await page.locator('.memory-node[aria-label="Cliente Officine Rossi"]').press("Enter");
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(350);
      const geometry = await page.locator(".memory-map").evaluate((map) => {
        const rect = (element: Element) => {
          const box = element.getBoundingClientRect();
          return {
            x: box.x,
            y: box.y,
            right: box.right,
            bottom: box.bottom,
            width: box.width,
            height: box.height,
            text: element.textContent,
          };
        };
        return {
          labels: [...map.querySelectorAll(".memory-label-layer > text")].map(rect),
          agents: [...map.querySelectorAll(".memory-agent-name")].map(rect),
          lit: [...map.querySelectorAll('.memory-node[data-lit="true"] .memory-point')].map(rect),
          selected: map.querySelector(".memory-label-layer > text.selected")
            ? rect(map.querySelector(".memory-label-layer > text.selected")!)
            : null,
          ring: map.querySelector(".memory-selection-ring")
            ? rect(map.querySelector(".memory-selection-ring")!)
            : null,
        };
      });
      if (searching) {
        await expect(page.locator(".memory-search-count")).toHaveText("13 fogli");
        expect(geometry.lit).toHaveLength(13);
        expect(geometry.labels).toHaveLength(13);
      }
      for (const label of geometry.labels) {
        for (const point of geometry.lit) {
          const cx = point.x + point.width / 2,
            cy = point.y + point.height / 2;
          const dx = Math.max(label.x - cx, 0, cx - label.right);
          const dy = Math.max(label.y - cy, 0, cy - label.bottom);
          expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(point.width / 2 - 0.5);
        }
      }
      const names = [...geometry.labels, ...geometry.agents];
      names.forEach((label, i) => {
        for (const other of names.slice(i + 1)) {
          if (label.y < other.bottom && label.bottom > other.y)
            expect(Math.max(other.x - label.right, label.x - other.right)).toBeGreaterThanOrEqual(
              7.5,
            );
        }
      });
      if (geometry.selected && geometry.ring) {
        const { selected: label, ring } = geometry;
        const cx = ring.x + ring.width / 2,
          cy = ring.y + ring.height / 2;
        const dx = Math.max(label.x - cx, 0, cx - label.right);
        const dy = Math.max(label.y - cy, 0, cy - label.bottom);
        expect(Math.hypot(dx, dy) - ring.width / 2 - 0.8).toBeGreaterThanOrEqual(5.5);
      }
      evidence.push({
        name,
        labels: geometry.labels.map((label) => label.text),
        lit: geometry.lit.length,
      });
      if (process.env.MEMORY_EVIDENCE_DIR)
        await page.screenshot({ path: join(process.env.MEMORY_EVIDENCE_DIR, `vero2-${name}.png`) });
    }
    if (process.env.MEMORY_EVIDENCE_DIR)
      await writeFile(
        join(process.env.MEMORY_EVIDENCE_DIR, "review-label-evidence.json"),
        JSON.stringify(evidence, null, 2),
      );
  });
});
