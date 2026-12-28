import { createReadStream, readdirSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

const mime: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".png": "image/png",
};
const root = path.resolve(import.meta.dirname, "../assets");

// Only serve known paths. Old bookmarks, onboarding images and previously sent links still work.
function artwork(target: "app" | "site", appIcons: readonly string[]) {
  const files = new Map<string, string>();
  const common = new Map(readdirSync(path.join(root, "web")).map((name) => [name, `web/${name}`]));
  common.set("wordmark.svg", "wordmark.svg");
  common.set("wordmark-dark.svg", "wordmark-dark.svg");
  common.set("symbol.svg", "secondfire-logo.svg");
  common.set("symbol-dark.svg", "symbol-dark.svg");
  common.set("app-1024.png", "mobile/icon.png");
  files.set("secondfire/icon-dark-192.png", "mobile/app-mark-dark.png");
  for (const prefix of target === "app" ? ["", "secondfire/", "pixel/"] : ["", "secondfire/"]) {
    for (const [name, file] of common) files.set(prefix + name, file);
  }
  for (const name of readdirSync(path.join(root, "site/examples"))) {
    const prefix = target === "app" ? "onboarding" : "brand/job-bots";
    files.set(`${prefix}/${name}`, `site/examples/${name}`);
  }
  for (const name of appIcons) {
    if (name.endsWith(".webp")) files.set(`app-icons/${name}`, "site/icon.webp");
  }
  if (target === "site") {
    for (const name of readdirSync(path.join(root, "site/avatars"))) {
      files.set(`avatars/bot-avatar-${name}`, `site/avatars/${name}`);
    }
    files.set("secondfire/welcome.jpg", "site/welcome.jpg");
    files.set("email/welcome.jpg", "site/welcome.jpg");
    for (const prefix of ["secondfire", "rakazo"]) {
      files.set(`brand/${prefix}-mark.png`, "desktop/default.png");
      files.set(`brand/${prefix}-mark-72.webp`, "site/mark-72.webp");
      files.set(`brand/kit/${prefix}-wordmark.svg`, "wordmark.svg");
      files.set(`brand/kit/${prefix}-icon.png`, "mobile/icon.png");
      files.set(`brand/kit/${prefix}-icon-preview.webp`, "site/icon.webp");
      files.set(`brand/kit/${prefix}-logo.png`, "site/logo.png");
      files.set(`brand/kit/${prefix}-logo-preview.webp`, "site/logo.webp");
      files.set(`brand/kit/${prefix}-mascot.png`, "desktop/default.png");
      files.set(`brand/kit/${prefix}-mascot-preview.webp`, "site/symbol.webp");
    }
  }
  return files;
}

export function webArtwork(target: "app" | "site", appIcons: readonly string[] = []) {
  const files = artwork(target, appIcons);
  return {
    serve(request: IncomingMessage, response: ServerResponse, next: () => void) {
      const file = files.get(request.url?.split("?")[0]?.slice(1) ?? "");
      if (!file) return next();
      response.setHeader("Content-Type", mime[path.extname(file)]!);
      createReadStream(path.join(root, file))
        .on("error", (error) => response.destroy(error))
        .pipe(response);
    },
    async publish(output: string, include?: ReadonlySet<string>) {
      for (const [name, file] of files) {
        if (include && !include.has(name)) continue;
        const to = path.join(output, name);
        await mkdir(path.dirname(to), { recursive: true });
        await copyFile(path.join(root, file), to);
      }
    },
  };
}
