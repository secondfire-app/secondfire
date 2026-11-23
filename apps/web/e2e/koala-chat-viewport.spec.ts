import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    setKoalaTestViewport: (height: number, offsetTop: number, event?: string) => void;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.clear();
    const viewport = Object.assign(new EventTarget(), {
      height: 852,
      offsetTop: 0,
      offsetLeft: 0,
      width: innerWidth,
      scale: 1,
    });
    Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
    window.setKoalaTestViewport = (height, offsetTop, event = "resize") => {
      Object.assign(viewport, { height, offsetTop });
      viewport.dispatchEvent(new Event(event));
    };
  });
});

for (const width of [393, 375, 360]) {
  for (const theme of ["light", "dark"]) {
    for (const state of [
      "rest",
      "typing",
      "running",
      "recording",
      "attachments",
      "running-attachments",
      "running-recording",
    ]) {
      test(`${width} ${theme} ${state}: header, text and composer fit the visible viewport`, async ({
        page,
      }, testInfo) => {
        const measurements: unknown[] = [];
        await page.setViewportSize({ width, height: 852 });
        await page.goto(
          `/e2e/fixtures/koala-chat-model.html?scenario=agent-default&long=1&theme=${theme}&state=${state}`,
        );
        const field = page.locator('textarea[role="combobox"]');
        await expect(field).toBeVisible();
        if (state === "typing")
          await field.fill(
            "Un testo abbastanza lungo da occupare diverse righe nella casella di scrittura.",
          );
        if (state.includes("recording")) {
          await page
            .getByRole("button", { name: "Tieni premuto per parlare", exact: true })
            .evaluate((el) => (el as HTMLButtonElement).click());
          await expect(page.getByTestId("hold-to-talk-strip")).toBeVisible();
        } else await field.focus();
        await page.evaluate(() => document.fonts.ready);
        expect(await field.evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
        expect(
          await page.locator("textarea ~ [inert]").evaluate((el) => getComputedStyle(el).fontSize),
        ).toBe("16px");
        for (const [height, top, event] of [
          [852, 0, "resize"],
          [440, 72, "resize"],
          [440, 116, "scroll"],
          [852, 0, "resize"],
        ] as const) {
          await page.evaluate(([h, t, e]) => window.setKoalaTestViewport(h, t, e), [
            height,
            top,
            event,
          ] as const);
          await expect
            .poll(async () =>
              page.locator("main").evaluate((el) => el.getBoundingClientRect().height),
            )
            .toBe(height);
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
          );
          const geometry = await page.evaluate(() => {
            const rect = (el: Element) => {
              const r = el.getBoundingClientRect();
              return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width };
            };
            const transcript = document.querySelector('[data-testid="transcript"]')!;
            const composer = document.querySelector("fieldset[aria-label]")!;
            const header = document.querySelector('[data-testid="bot-settings-trigger"]')!
              .parentElement!;
            return {
              main: rect(document.querySelector("main")!),
              header: rect(header),
              transcript: rect(transcript),
              transcriptPaddingTop: Number.parseFloat(getComputedStyle(transcript).paddingTop),
              transcriptScrollPaddingTop: Number.parseFloat(
                getComputedStyle(transcript).scrollPaddingTop,
              ),
              composer: rect(composer),
              bar: rect(document.querySelector('[data-testid="composer-bar"]')!),
              field: rect(document.querySelector('[data-testid="composer-field"]')!),
              buttons: [...document.querySelectorAll("main button")]
                .filter(
                  (el) =>
                    el.getClientRects().length &&
                    getComputedStyle(el).visibility !== "hidden" &&
                    !el.closest('[data-testid="transcript"]'),
                )
                .map(rect),
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth,
            };
          });
          expect(geometry.main.top).toBe(top);
          expect(geometry.header.top).toBeGreaterThanOrEqual(top);
          // Koala's November 22 layout keeps the header floating over the transcript.
          // Its content and scroll targets still reserve enough room below the title.
          expect(geometry.transcript.top).toBeLessThanOrEqual(geometry.header.top);
          expect(geometry.transcript.top + geometry.transcriptPaddingTop).toBeGreaterThanOrEqual(
            geometry.header.bottom,
          );
          expect(
            geometry.transcript.top + geometry.transcriptScrollPaddingTop,
          ).toBeGreaterThanOrEqual(geometry.header.bottom);
          expect(geometry.transcript.bottom).toBeLessThanOrEqual(geometry.composer.top);
          expect(geometry.composer.bottom).toBe(top + height);
          expect(geometry.field.width).toBeGreaterThanOrEqual(120);
          expect(geometry.scrollWidth).toBe(geometry.clientWidth);
          for (const rect of [geometry.bar, ...geometry.buttons]) {
            expect(rect.left).toBeGreaterThanOrEqual(0);
            expect(rect.right).toBeLessThanOrEqual(width);
          }
          const lastLine = await page.locator('[data-message-id="invented-15"]').evaluate((el) => {
            const range = document.createRange();
            const node = [...el.querySelectorAll("p")].at(-1)!;
            range.selectNodeContents(node);
            return [...range.getClientRects()].at(-1)!.bottom;
          });
          measurements.push({ height, top, state, lastLine, ...geometry });
          expect(lastLine, JSON.stringify({ height, top, state, geometry })).toBeLessThanOrEqual(
            geometry.transcript.bottom,
          );
          if (state === "rest" || state === "running") {
            await expect(page.locator(".koala-composer-placeholder")).toBeVisible();
            expect(await field.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(
              36,
            );
          }
          if (
            width === 393 &&
            ["rest", "running", "recording"].includes(state) &&
            (top === 72 || (top === 0 && height === 852))
          )
            await page.screenshot({
              path: testInfo.outputPath(
                `viewport-${theme}-${state}-${top === 72 ? "open" : "closed"}.png`,
              ),
            });
        }
        await testInfo.attach("geometry", {
          body: JSON.stringify(measurements, null, 2),
          contentType: "application/json",
        });
      });
    }
  }
}

test("the jump control floats inside the transcript, and a growing composer never overlaps messages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/e2e/fixtures/koala-chat-model.html?scenario=agent-default&long=1");
  const transcript = page.getByTestId("transcript");
  const jump = page.locator("[data-koala-jump-latest]");
  await expect(transcript).toBeVisible();
  await transcript.evaluate((el) => {
    el.dispatchEvent(new Event("touchstart", { bubbles: true }));
    el.scrollTop -= 160;
    el.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await expect(jump).toHaveAttribute("aria-hidden", "false");
  const scroll = await transcript.boundingBox();
  const button = await jump.boundingBox();
  expect(button!.y).toBeGreaterThanOrEqual(scroll!.y);
  expect(button!.y + button!.height).toBeLessThanOrEqual(scroll!.y + scroll!.height);
  expect(
    Math.abs(button!.x + button!.width / 2 - (scroll!.x + scroll!.width / 2)),
  ).toBeLessThanOrEqual(1);
  const readingPosition = await transcript.evaluate((el) => el.scrollTop);
  await page.evaluate(() => window.setKoalaTestViewport(440, 72));
  await expect
    .poll(() => transcript.evaluate((el) => el.clientHeight))
    .toBeLessThan(scroll!.height);
  expect(await transcript.evaluate((el) => el.scrollTop)).toBe(readingPosition);
  await jump.click();
  await expect(jump).toHaveAttribute("aria-hidden", "true");
  const before = await transcript.boundingBox();
  await page.getByRole("combobox").fill("Riga di prova\n".repeat(6));
  await expect
    .poll(async () => (await transcript.boundingBox())!.height)
    .toBeLessThan(before!.height);
  const after = await transcript.boundingBox();
  const composer = await page.locator("fieldset[aria-label]").boundingBox();
  expect(after!.height).toBeLessThan(before!.height);
  expect(after!.y + after!.height).toBeLessThanOrEqual(composer!.y);
});

test("wide screens retain the floating header and do not follow the simulated keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 852 });
  await page.goto("/e2e/fixtures/koala-chat-model.html?scenario=agent-default");
  await expect(page.getByTestId("composer-bar")).toBeVisible();
  const before = await page.locator("main").boundingBox();
  await page.evaluate(() => window.setKoalaTestViewport(440, 72));
  expect(await page.locator("main").boundingBox()).toEqual(before);
  const header = await page.getByTestId("bot-settings-trigger").boundingBox();
  const transcript = await page.getByTestId("transcript").boundingBox();
  expect(transcript!.y).toBeLessThan(header!.y);
});
