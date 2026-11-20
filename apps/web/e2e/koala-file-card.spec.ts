import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { samplePdf, samplePng, serveArtifacts } from "./helpers/sample-files";

// Koala: the file card in a message stays inside the message column, and tapping it opens a
// preview with «Scarica» and «Chiudi» (PDF pages drawn by the app, not by the browser's viewer).
// KOALA_SHOTS_DIR saves the screens for review.

const PDF_NAME = "relazione-trimestrale-ferramenta-lucciola-terzo-trimestre-2026.pdf";
const SHOTS_DIR = process.env.KOALA_SHOTS_DIR;

async function shot(page: Page, name: string) {
  if (!SHOTS_DIR) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS_DIR}/${name}.png`, animations: "disabled" });
}

async function openFixture(page: Page) {
  await page.emulateMedia({ colorScheme: "dark" });
  await serveArtifacts(page, {
    "pdf-1": samplePdf(["Ferramenta Lucciola S.r.l.", "Pagina due"]),
    "png-1": samplePng(),
  });
  await page.goto("/e2e/fixtures/koala-file-card.html");
  await expect(page.getByText("Ecco la relazione del trimestre")).toBeVisible();
}

for (const width of [393, 1280]) {
  test.describe(`${width}px`, () => {
    test.use({
      viewport: { width, height: width === 393 ? 852 : 800 },
      ...(width === 393 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
    });

    test("the card stays in the message column with the name shortened in the middle", async ({
      page,
    }) => {
      await openFixture(page);
      const card = page.getByRole("button", { name: `Anteprima di ${PDF_NAME}` });
      await expect(card).toBeVisible();
      await shot(page, `dopo-${width}-scheda`);

      const bubble = page.getByTestId("message-user-bubble");
      const cardBox = (await card.locator("xpath=../..").boundingBox())!;
      const bubbleBox = (await bubble.boundingBox())!;
      expect(cardBox.x).toBeGreaterThanOrEqual(0);
      expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(width);
      // Right-aligned like the user's bubble above it.
      expect(Math.abs(cardBox.x + cardBox.width - (bubbleBox.x + bubbleBox.width))).toBeLessThan(2);
      // The end of the name and its extension stay visible.
      const name = card.locator("[data-file-name]");
      await expect(name).toHaveAttribute("title", PDF_NAME);
      await expect(name.locator("span").last()).toHaveText("e-2026.pdf");
      await expect(name.locator("span").last()).toBeInViewport({ ratio: 1 });
    });

    test("tapping a PDF opens pages drawn in the app, with Scarica and Chiudi", async ({
      page,
    }) => {
      await openFixture(page);
      const card = page.getByRole("button", { name: `Anteprima di ${PDF_NAME}` });
      await card.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("iframe")).toHaveCount(0);
      const pages = dialog.getByRole("img", { name: /Pagina \d di 2/ });
      await expect(pages).toHaveCount(2);
      // The first page is drawn: its canvas has pixels, not the empty default size.
      await expect
        .poll(() => pages.first().evaluate((canvas: HTMLCanvasElement) => canvas.width))
        .toBeGreaterThan(300);
      const download = dialog.getByRole("button", { name: `Scarica ${PDF_NAME}` });
      const close = dialog.getByRole("button", { name: "Chiudi anteprima" });
      await expect(download).toContainText("Scarica");
      await expect(close).toContainText("Chiudi");
      await expect(download).toBeInViewport({ ratio: 1 });
      await expect(close).toBeInViewport({ ratio: 1 });
      await shot(page, `dopo-${width}-pdf`);

      const saved = page.waitForEvent("download");
      await download.click();
      expect((await saved).suggestedFilename()).toBe(PDF_NAME);
      await close.click();
      await expect(dialog).toHaveCount(0);
      await expect(card).toBeFocused();
    });

    test("an image file opens in the app and other files explain the download", async ({
      page,
    }) => {
      await openFixture(page);
      await page.getByRole("button", { name: "Anteprima di ricevuta.png" }).click();
      const imageDialog = page.getByRole("dialog");
      await expect(imageDialog.getByRole("img", { name: "ricevuta.png" })).toBeVisible();
      await expect(imageDialog.getByRole("button", { name: "Chiudi anteprima" })).toBeVisible();
      await shot(page, `dopo-${width}-immagine`);
      await imageDialog.getByRole("button", { name: "Chiudi anteprima" }).click();
      await expect(imageDialog).toHaveCount(0);

      await page.getByRole("button", { name: "Apri fatture-terzo-trimestre.zip" }).click();
      const otherDialog = page.getByRole("dialog");
      await expect(
        otherDialog.getByText("L'anteprima non è disponibile per questo tipo di file."),
      ).toBeVisible();
      await shot(page, `dopo-${width}-altro`);
      const saved = page.waitForEvent("download");
      await otherDialog.getByRole("button", { name: "Scarica", exact: true }).click();
      expect((await saved).suggestedFilename()).toBe("fatture-terzo-trimestre.zip");
    });
  });
}
