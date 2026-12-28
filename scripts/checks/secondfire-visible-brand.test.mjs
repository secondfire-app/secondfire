import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compileSecondfireCatalog } from "../../packages/i18n/secondfire/compile-catalog.ts";

const root = new URL("../../", import.meta.url);
const read = (file) => readFile(new URL(file, root), "utf8");
const oldName = /\b(?:Koala Team|rakazo|Pixel)\b/i;
// Reviewed exceptions are names of files and data stores, never UI copy.
const technical = new Set([
  "Koala Team.app",
  "Koala Team Safe Storage",
  "Koala Team Apps",
  "<string>dev.rakazo.desktop.speech</string>",
  "<string>dev.rakazo.desktop.mac-apps</string>",
]);
function check(label, value) {
  if (typeof value !== "string" || technical.has(value.trim())) return;
  assert.doesNotMatch(value, oldName, `${label} contains a previous product name`);
}

test("all compiled web and phone catalogs use Secondfire", async () => {
  const locales = new URL("packages/i18n/locales/", root);
  for (const entry of await readdir(locales, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const filename = fileURLToPath(new URL(`${entry.name}/messages.po`, locales));
    const { source } = await compileSecondfireCatalog(filename);
    const { messages } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
    for (const [id, value] of Object.entries(messages)) {
      // The reserved peer id is a protocol value.
      check(`${entry.name} ${id}`, JSON.stringify(value).replaceAll("rakazo-shared", ""));
    }
  }
});

test("memory settings sent by the server have a translation that names Secondfire", async () => {
  const translated =
    (await read("apps/web/src/components/models/ProviderSettingsForm.tsx")) +
    (await read("packages/i18n/src/secondfire/memory-fields.ts"));
  const providers = "packages/adapters/src/providers/memory/";
  const files = (await readdir(new URL(providers, root), { recursive: true }))
    .filter((file) => file.endsWith("-memory.ts"))
    .map((file) => providers + file);
  for (const file of ["packages/adapters/src/memory/memory-provider-descriptor.ts", ...files]) {
    for (const [, text] of (await read(file)).matchAll(
      /(?:label|description|message):\s*"([^"]+)"/g,
    )) {
      if (oldName.test(text))
        assert.ok(translated.includes(JSON.stringify(text)), `${file} shows untranslated: ${text}`);
    }
  }
});

test("Secondfire copy stays clear of old names outside Lingui", async () => {
  for (const file of [
    "packages/secondfire-brand/src/guide.ts",
    "packages/secondfire-brand/src/auth-copy.ts",
    "apps/secondfire/assets/it.lproj/InfoPlist.strings",
    "apps/desktop/native/speech/secondfire-Info.plist",
    "apps/desktop/native/mac-apps/secondfire-Info.plist",
    "apps/desktop/src/main/updates/secondfire-update-messages.ts",
    "apps/mobile/secondfire-app-config.cjs",
    "apps/api/src/account/secondfire-memory-archive.ts",
    "apps/api/src/email/marketing-email.ts",
    "apps/api/src/meetings/media/meeting-page.ts",
    "apps/api/src/meetings/calendar/calendar-routes.ts",
    "apps/api/src/bot-access/openapi.ts",
  ]) {
    const source = await read(file);
    for (const [i, line] of source.split("\n").entries()) {
      if (file.endsWith("secondfire-update-messages.ts") && line.includes('":'))
        check(file + i, line.slice(line.indexOf('":') + 2));
      else if (
        !/^(import |} from "@secondfire\/)/.test(line) &&
        !line.includes('value.replaceAll("Rakazo",')
      ) {
        const text = line
          .replaceAll("x-rakazo-task-id", "")
          // An update host the phone app refuses, never copy.
          .replace('"u.expo.dev", "rakazo.com"', "");
        check(file + (i + 1), text);
      }
    }
  }
});
