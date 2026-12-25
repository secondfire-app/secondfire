import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { getConfig } from "@lingui/conf";

const root = new URL("../../", import.meta.url);
const overridesPath = "packages/i18n/secondfire/messages.json";
const baselinePath = "packages/i18n/secondfire/upstream-translations.json";
const config = getConfig({ configPath: fileURLToPath(new URL("lingui.config.ts", root)) });
const format = config.format;

async function readJson(path) {
  return JSON.parse(await readFile(new URL(path, root), "utf8"));
}

function reviewOverrides(locale, overrides, originals, baseline) {
  const issues = [];
  for (const [id, override] of Object.entries(overrides)) {
    if (!Object.hasOwn(originals, id)) continue;
    const translation = originals[id].translation ?? "";
    const entry = `${overridesPath} [${locale}] ${JSON.stringify(id)} (${override.message})`;
    if (translation === override.translation) {
      issues.push(`${entry}: remove the override, which matches the upstream translation.`);
    } else if (translation !== baseline[id]) {
      const previous = Object.hasOwn(baseline, id) ? JSON.stringify(baseline[id]) : "(unrecorded)";
      issues.push(
        `${entry}: review the override. Upstream was ${previous}, now ${JSON.stringify(translation)}. Record the reviewed upstream text in ${baselinePath} if keeping the override.`,
      );
    }
  }
  for (const id of Object.keys(baseline)) {
    if (Object.hasOwn(overrides, id) && Object.hasOwn(originals, id)) continue;
    issues.push(
      `${baselinePath} [${locale}] ${JSON.stringify(id)}: remove the baseline entry and review any remaining override. The pair no longer exists.`,
    );
  }
  return issues;
}

test("Koala overrides differ from their reviewed upstream translations", async () => {
  const overrides = await readJson(overridesPath);
  const baseline = await readJson(baselinePath);
  const issues = [];
  for (const locale of new Set([...Object.keys(overrides), ...Object.keys(baseline)])) {
    const filename = new URL(`packages/i18n/locales/${locale}/messages.po`, root);
    const originals = await format.parse(await readFile(filename, "utf8"), {
      filename: fileURLToPath(filename),
      locale,
      sourceLocale: config.sourceLocale,
    });
    issues.push(
      ...reviewOverrides(locale, overrides[locale] ?? {}, originals, baseline[locale] ?? {}),
    );
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("override review finds changed, identical and new upstream values", () => {
  const overrides = {
    changed: { message: "Changed", translation: "Koala" },
    same: { message: "Same", translation: "Same text" },
    collision: { message: "Collision", translation: "Koala" },
    unchanged: { message: "Unchanged", translation: "Koala" },
    exclusive: { message: "Exclusive", translation: "Koala" },
  };
  const originals = {
    changed: { translation: "New" },
    same: { translation: "Same text" },
    collision: { translation: "" },
    unchanged: { translation: "Original" },
  };
  const baseline = { changed: "Old", same: "Old", unchanged: "Original", removed: "Old" };
  const issues = reviewOverrides("it", overrides, originals, baseline);
  assert.equal(issues.length, 4);
  assert.match(issues[0], /\[it\] "changed".*Upstream was "Old", now "New"/);
  assert.match(issues[1], /\[it\] "same".*remove the override/);
  assert.match(issues[2], /\[it\] "collision".*Upstream was \(unrecorded\), now ""/);
  assert.match(issues[3], /\[it\] "removed".*remove the baseline entry/);
});

test("Lingui rewrites the upstream Italian catalog without any Koala translation overrides", async () => {
  const filename = new URL("packages/i18n/locales/it/messages.po", root);
  const existing = await readFile(filename, "utf8");
  const context = {
    filename: fileURLToPath(filename),
    locale: "it",
    sourceLocale: config.sourceLocale,
  };
  const messages = await format.parse(existing, context);
  const rewritten = await format.serialize(messages, { ...context, existing });
  const result = await format.parse(rewritten, context);
  const { it: overrides } = await readJson(overridesPath);
  for (const [id, override] of Object.entries(overrides)) {
    assert.notEqual(result[id]?.translation, override.translation, JSON.stringify(id));
  }
});

test("merged English and Italian catalogs contain no visible Rakazo brand text", async () => {
  const overrides = await readJson(overridesPath);
  const leaks = [];
  for (const locale of ["en", "it"]) {
    const filename = new URL(`packages/i18n/locales/${locale}/messages.po`, root);
    const originals = await format.parse(await readFile(filename, "utf8"), {
      filename: fileURLToPath(filename),
      locale,
      sourceLocale: config.sourceLocale,
    });
    const merged = { ...originals, ...(overrides[locale] ?? {}) };
    for (const [id, entry] of Object.entries(merged)) {
      const text = entry.translation || entry.message || "";
      if (/rakazo/i.test(text)) {
        leaks.push(`[${locale}] ${JSON.stringify(id)}: ${JSON.stringify(text)}`);
      }
    }
  }
  assert.deepEqual(leaks, [], leaks.join("\n"));
});

test("generated override ids use the characters Lingui looks up", async () => {
  // Lingui writes "_" and "-" where plain base64 has "/" and "+": those ids never match a text.
  const overrides = await readJson(overridesPath);
  const unreachable = Object.entries(overrides).flatMap(([locale, messages]) =>
    Object.keys(messages)
      .filter((id) => /^[A-Za-z0-9+/_-]{6}$/.test(id) && /[+/]/.test(id))
      .map((id) => `[${locale}] ${id}`),
  );
  assert.deepEqual(unreachable, []);
});
