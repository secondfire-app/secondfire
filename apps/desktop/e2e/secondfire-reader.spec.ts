import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron as electron, test } from "@playwright/test";
import { inspectAttachmentReader } from "./secondfire-reader.js";
import { serveReader } from "./secondfire-reader-server.js";
import { shownWindow } from "./shown-window.js";

const screen = process.env.SECONDFIRE_READER_SCREEN;
test.skip(
  !screen,
  "This check requires the private Xvfb screen in the attachment reader workflow.",
);

test("Home shows the proposed PDF in the thumbnail and the reader", async () => {
  test.setTimeout(60_000);
  if (!screen) throw new Error("Missing Xvfb screen");
  const server = await serveReader();
  const profile = await mkdtemp(path.join(tmpdir(), "secondfire-reader-"));
  try {
    const app = await electron.launch({
      args: ["."],
      cwd: path.resolve(import.meta.dirname, ".."),
      env: {
        ...process.env,
        RAKAZO_PERFORMANCE_USER_DATA: profile,
        RAKAZO_WEB_URL: server.origin,
      },
    });
    try {
      const page = await shownWindow(app);
      // The window can be visible while the app's initial navigation is still in flight.
      await page.waitForURL((url) => url.origin === server.origin, { waitUntil: "load" });
      const native = await app.browserWindow(page);
      const origin = await native.evaluate((win) => {
        win.setContentBounds({ x: 0, y: 0, width: 1416, height: 900 });
        return win.getContentBounds();
      });
      await page.addInitScript(() => {
        if (window !== window.top) return;
        // The first page may already have remembered the current look for this window.
        sessionStorage.setItem("secondfire.look.reader", "new");
        localStorage.setItem("secondfire.look.reader", "new");
      });
      await page.goto(`${server.origin}/app`, {
        waitUntil: "domcontentloaded",
      });
      await inspectAttachmentReader(page, screen, origin, (name) => test.info().outputPath(name));
    } finally {
      await app.close();
    }
  } finally {
    await server.close();
    await rm(profile, { recursive: true, force: true });
  }
});
