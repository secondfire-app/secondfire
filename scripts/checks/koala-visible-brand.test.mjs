import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { getConfig } from "@lingui/conf";

const root = new URL("../../", import.meta.url);
const read = (file) => readFile(new URL(file, root), "utf8");
const oldName = /\b(?:Koala Team|rakazo)\b/i;
// Reviewed exceptions are names of files and data stores, never UI copy.
const technical = new Set([
  "Koala Team.app",
  "Koala Team Safe Storage",
  "Koala Team Apps",
  "<string>dev.rakazo.desktop.speech</string>",
]);
function check(label, value) {
  if (typeof value !== "string" || technical.has(value.trim())) return;
  assert.doesNotMatch(value, oldName, `${label} contains a previous product name`);
}

test("Pixel is the only name in effective English and Italian messages", async () => {
  const config = getConfig({ configPath: fileURLToPath(new URL("lingui.config.ts", root)) });
  const overrides = JSON.parse(await read("packages/i18n/koala/messages.json"));
  for (const tag of ["en", "it"]) {
    const po = await read(`packages/i18n/locales/${tag}/messages.po`);
    const base = await config.format.parse(po, {
      locale: tag,
      sourceLocale: config.sourceLocale,
      filename: fileURLToPath(new URL(`packages/i18n/locales/${tag}/messages.po`, root)),
    });
    for (const [id, item] of Object.entries({ ...base, ...overrides[tag] })) {
      check(`${tag} ${id}`, item.translation || item.message);
    }
  }
});

test("Pixel copy stays clear of old names outside Lingui", async () => {
  for (const file of [
    "packages/koala-brand/src/guide.ts",
    "packages/koala-brand/src/auth-copy.ts",
    "apps/koala-pilot/assets/it.lproj/InfoPlist.strings",
    "apps/desktop/native/speech/koala-Info.plist",
    "apps/desktop/src/main/updates/koala-update-messages.ts",
    "apps/mobile/koala-app-config.cjs",
    "apps/api/src/account/koala-memory-archive.ts",
    "apps/api/src/email/marketing-email.ts",
    "apps/api/src/meetings/media/meeting-page.ts",
    "apps/api/src/meetings/calendar/calendar-routes.ts",
    "apps/api/src/bot-access/openapi.ts",
  ]) {
    const source = await read(file);
    for (const [i, line] of source.split("\n").entries()) {
      if (file.endsWith("koala-update-messages.ts") && line.includes('":'))
        check(file + i, line.slice(line.indexOf('":') + 2));
      else if (
        !/^(import |} from "@rakazo\/)/.test(line) &&
        !line.includes('value.replaceAll("Rakazo",')
      ) {
        // Keep the published docs address and wire header unchanged.
        const text = line
          .replaceAll("https://rakazo.com/docs/bot-api/", "")
          .replaceAll("x-rakazo-task-id", "");
        check(file + (i + 1), text);
      }
    }
  }
});
