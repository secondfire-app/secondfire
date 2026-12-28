import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { webArtwork } from "./web-assets.js";

it("publishes the same site artwork for old bookmarks and current downloads", async () => {
  const dir = await mkdtemp(join(tmpdir(), "brand-"));
  try {
    const pairs = [
      "mark.png",
      "mark-72.webp",
      "kit/wordmark.svg",
      "kit/icon.png",
      "kit/icon-preview.webp",
      "kit/logo.png",
      "kit/logo-preview.webp",
      "kit/mascot.png",
      "kit/mascot-preview.webp",
    ].map((file) => {
      const path = file.replace(/([^/]+)$/, "secondfire-$1");
      return [`brand/${path}`, `brand/${path.replace("secondfire-", "rakazo-")}`] as const;
    });
    await webArtwork("site").publish(dir, new Set(pairs.flat()));
    for (const [current, previous] of pairs) {
      expect((await readFile(join(dir, previous))).equals(await readFile(join(dir, current)))).toBe(
        true,
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
