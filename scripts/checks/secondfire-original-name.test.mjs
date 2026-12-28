import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gitEnvironment } from "../git-environment.mjs";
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

for (const [file, input] of [
  ["notes.ts", "const notes = `first\n# Rakazo fax notes\n`;"],
  ["stars.ts", `const notes = \`first \${name}\n* Rakazo fax notes\n\`;`],
  ["script.sh", "cat <<'END'\n# Rakazo fax notes\nEND"],
  ["note.py", 'body = """\n# Rakazo fax notes\n"""'],
  ["script.yml", "run: |\n  # Rakazo fax notes"],
  ["sample.txt", "* Rakazo fax notes"],
  ["data.ts", 'const name = "RakazoSession";'],
  ["client.js", "const agent = 'RakazoDesktop/2';"],
  ["job.ts", "const message = `first\nRakazoJob`;"],
]) {
  test(`review changed text in ${file} before normalizing it`, () => {
    assert.throws(() => normalizeText(file, input), /Unreviewed display/);
  });
}

function exampleTree(t) {
  const cwd = mkdtempSync(join(tmpdir(), "name-review-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const options = { cwd, env: gitEnvironment(), encoding: "utf8" };
  const git = (...args) => execFileSync("git", args, options).trim();
  const script = fileURLToPath(new URL("../secondfire/name/normalize.mjs", import.meta.url));
  const folder = ".github/ISSUE_TEMPLATE";
  const file = `${folder}/bug.yml`;
  const content = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replaceAll(
    "Secondfire",
    "Rakazo",
  );
  git("init", "-q");
  mkdirSync(join(cwd, folder), { recursive: true });
  mkdirSync(join(cwd, "docs/secondfire"), { recursive: true });
  writeFileSync(join(cwd, file), content);
  const approved = `${folder}/feature.yml`;
  writeFileSync(
    join(cwd, approved),
    readFileSync(new URL(`../../${approved}`, import.meta.url), "utf8").replaceAll(
      "Secondfire",
      "Rakazo",
    ),
  );
  git("add", folder);
  writeFileSync(join(cwd, "docs/secondfire/UPSTREAM"), git("write-tree"));
  writeFileSync(join(cwd, file), `${content}title: Rakazo fax\n`);
  writeFileSync(join(cwd, "one.ts"), 'const first = "Rakazo Fax Line/";');
  writeFileSync(join(cwd, "two.ts"), 'const second = "Rakazo Linked Phone: ";');
  git("add", ".");
  const tree = git("write-tree");
  return (command, ...args) =>
    spawnSync(process.execPath, [script, command, tree, ...args], options);
}

test("the conversion reports all files awaiting review together", (t) => {
  const code = "/**\n * Rakazo notes\n */\nexport type RakazoSession = string;";
  assert.equal(normalizeText("session.ts", code), code.replaceAll("Rakazo", "Secondfire"));
  assert.equal(normalizeText("script.sh", "# Rakazo notes"), "# Secondfire notes");
  const result = exampleTree(t)("--tree");
  assert.notEqual(result.status, 0);
  for (const file of ["bug.yml", "one.ts", "two.ts"]) assert.ok(result.stderr.includes(file), file);
});

test("pending inspection hides reviewed rows in a modified file", (t) => {
  const run = exampleTree(t);
  const result = run("--inspect", "--pending");
  assert.equal(result.status, 0, result.stderr);
  const records = result.stdout
    .trim()
    .split("\n")
    .map((row) => JSON.parse(row));
  assert.equal(records.length, 3);
  assert.ok(!result.stdout.includes("feature.yml"));
  const full = run("--inspect");
  assert.equal(full.status, 0, full.stderr);
  assert.ok(full.stdout.includes("feature.yml"));
  assert.deepEqual(records[0].rows, [["title: Rakazo fax", "title: Secondfire fax"]]);
  assert.match(records[0].digest, /^3 /);
});
