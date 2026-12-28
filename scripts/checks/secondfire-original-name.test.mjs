import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inventory } from "../secondfire/name/exceptions.mjs";
import { normalizeText, originalPath } from "../secondfire/name/rules.mjs";

test("only reviewed upstream names remain in tracked paths and text", () => {
  const approved = JSON.parse(
    readFileSync(new URL("../secondfire/name/exceptions.json", import.meta.url), "utf8"),
  );
  const found = inventory();
  const changed = [...new Set([...Object.keys(approved), ...Object.keys(found)])].filter(
    (file) => approved[file] !== found[file],
  );
  assert.deepEqual(
    changed,
    [],
    `Review changed references before updating the exception list:\n${changed.join("\n")}`,
  );
});

test("the packaged Mac screenshot still selects one setup test after normalization", () => {
  const read = (file) => {
    const text = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    // Recreate the incoming title even after the checked-in files were converted.
    return normalizeText(file, text.replaceAll("Secondfire Cloud", "Rakazo Cloud"));
  };
  const workflow = read(".github/workflows/desktop-macos-screenshot.yml");
  const pattern = workflow.match(/--grep "([^"]+)"/)?.[1];
  assert.ok(pattern);
  const titles = read("apps/desktop/e2e/setup.spec.ts").matchAll(/^test\("([^"]+)"/gm);
  assert.equal([...titles].filter(([, title]) => new RegExp(pattern).test(title)).length, 1);
});

test("normalization separates workspace names, runtime contracts and attribution", () => {
  const source = [
    'import type { RakazoDesktop } from "@rakazo/contracts";',
    "// SECONDFIRE: brand",
    'const title = "Welcome to Rakazo";',
    'const header = "x-rakazo-space-id";',
    'const token = "rakazo.session_token";',
    'const context = "rakazo/content/v1";',
    'const role = "rakazo_app";',
    "const page = window.RakazoPage;",
    'const image = "ghcr.io/elie222/rakazo/computer:edge";',
    'const app = "com.rakazo.app";',
    'const published = "@rakazo/cli";',
    'const external = "@rakazo/external";',
    "const site = process.env.RAKAZO_HOST;",
    "// Copyright Rakazo contributors",
  ].join("\n");
  const result = normalizeText("packages/example/index.test.ts", source);
  assert.equal(
    result,
    source
      .replace("@rakazo/contracts", "@secondfire/contracts")
      .replace("RakazoDesktop", "SecondfireDesktop")
      .replace("Welcome to Rakazo", "Welcome to Secondfire"),
  );
  assert.equal(normalizeText("packages/example/index.test.ts", result), result);
  for (const file of [
    "NOTICE",
    "LICENSE",
    "patches/example.patch",
    "packages/db/prisma/migrations/old/migration.sql",
  ])
    assert.equal(normalizeText(file, source), source);
  assert.equal(
    originalPath("apps/mobile/modules/rakazo-live-audio/ios/a.swift"),
    "apps/mobile/modules/secondfire-live-audio/ios/a.swift",
  );
  assert.equal(
    originalPath("infra/systemd/rakazo-backup.service"),
    "infra/systemd/rakazo-backup.service",
  );
});

test("a new display rewrite needs review before it can erase a persisted prefix", () => {
  const row = 'const prefix = "Rakazo Paired Tablet: ";';
  assert.throws(() => normalizeText("packages/auth/src/tablet.ts", row), /Unreviewed display/);
});

test("a reviewed display file cannot hide a new value or a second copy", () => {
  const file = ".github/ISSUE_TEMPLATE/bug.yml";
  const input = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replaceAll(
    "Secondfire",
    "Rakazo",
  );
  const converted = normalizeText(file, input);
  assert.notEqual(converted, input);
  assert.throws(() => normalizeText(file, input + input), /Unreviewed display/);
  assert.throws(
    () => normalizeText(file, input.replace("Rakazo", "Rakazo installation")),
    /Unreviewed display/,
  );
});
