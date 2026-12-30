import { copyFile, readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";

type Point = { x: number; y: number };

// Chromium paints PDF pages on a separate surface. Read the actual screen, including clipping,
// the preview overlay and the viewer, relative to the window's content area.
async function greenPage(frame: Locator, screen: string, origin: Point) {
  const box = await frame.boundingBox();
  if (!box || box.width < 100 || box.height < 100) return false;
  const xwd = await readFile(screen);
  if (xwd.readUInt32BE(44) !== 32) throw new Error("Expected a 32 bit Xvfb screen");
  const bytes = xwd.readUInt32BE(0) + xwd.readUInt32BE(76) * 12;
  const stride = xwd.readUInt32BE(48);
  for (const fraction of [0.4, 0.5, 0.6]) {
    const x = Math.round(origin.x + box.x + box.width * fraction);
    const y = Math.round(origin.y + box.y + box.height * fraction);
    if ((xwd.readUInt32LE(bytes + y * stride + x * 4) & 0xffffff) !== 0x00ff00) return false;
  }
  return true;
}

export async function inspectAttachmentReader(
  page: Page,
  screen: string,
  origin: Point,
  output: (name: string) => string,
) {
  async function check(selector: string, name: string) {
    const frame = page.locator(selector);
    try {
      await expect(frame).toBeVisible({ timeout: 10_000 });
      await expect(frame).toBeInViewport();
      await expect
        .poll(() => greenPage(frame, screen, origin), {
          timeout: 8_000,
          message: name,
        })
        .toBe(true);
    } finally {
      await copyFile(screen, output(`${name}.xwd`));
    }
  }

  await check(".look-preview iframe", "thumbnail");
  await page.locator(".look-preview button").click();
  await check(".look-file-dialog iframe", "document");
}
