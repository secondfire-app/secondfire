import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gitEnvironment } from "../git-environment.mjs";

const script = fileURLToPath(new URL("../secondfire/check-map.mjs", import.meta.url));

function fixture(t, { original = "<p>before</p>\n\nexport const text = 1;\n", env } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "secondfire-map-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const options = { cwd, env: gitEnvironment(env), encoding: "utf8" };
  const git = (...args) => execFileSync("git", args, options).trim();
  function write(path, content) {
    const target = join(cwd, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  function commit() {
    git("add", ".");
    git("-c", "user.name=Map Test", "-c", "user.email=map@example.test", "commit", "-qm", "test");
  }
  git("init", "-q");
  git("config", "protocol.https.allow", "never");
  write("upstream with spaces.tsx", original);
  write("package.json", "{}\n");
  commit();
  const upstream = git("rev-parse", "HEAD");
  write("docs/secondfire/UPSTREAM", `${upstream}\n`);
  function map(own = "ours/code.ts", exception = "voice") {
    write(
      "docs/secondfire/MAP.md",
      [
        "## `voice` — Voice",
        "### Secondfire files",
        `- \`${own}\``,
        "## `pages` — Pages",
        "## Exceptions",
        `| \`package.json\`   | \`${exception}\`   | JSON has no comments.   |`,
      ].join("\n"),
    );
  }
  map();
  write("ours/code.ts", "export const example = true;\n");
  write("package.json", '{ "name": "secondfire" }\n');
  return {
    cwd,
    git,
    write,
    map,
    commit,
    check: () => spawnSync(process.execPath, [script], options),
  };
}

test("keeps the fixture and direct map check away from an inherited Git repository", (t) => {
  const sentinel = mkdtempSync(join(tmpdir(), "secondfire-map-sentinel-"));
  t.after(() => rmSync(sentinel, { force: true, recursive: true }));
  const marker = join(sentinel, "marker");
  writeFileSync(marker, "untouched\n");
  const env = {
    ...gitEnvironment(),
    GIT_DIR: join(sentinel, ".git"),
    GIT_WORK_TREE: sentinel,
    GIT_INDEX_FILE: join(sentinel, "index"),
  };
  const repo = fixture(t, { env });
  repo.commit();

  const fixtureCheck = repo.check();
  assert.equal(fixtureCheck.status, 0, fixtureCheck.stderr);
  const directCheck = spawnSync(process.execPath, [script], {
    cwd: repo.cwd,
    env,
    encoding: "utf8",
  });
  assert.equal(directCheck.status, 0, directCheck.stderr);
  assert.deepEqual(readdirSync(sentinel), ["marker"]);
  assert.equal(readFileSync(marker, "utf8"), "untouched\n");
});

test("counts replacements, additions and deletions, excluding markers", (t) => {
  const repo = fixture(t);
  repo.write(
    "upstream with spaces.tsx",
    "{/* SECONDFIRE: pages */}\n<p>after</p>\n\n// SECONDFIRE: voice\n",
  );
  repo.map("ours/");
  repo.commit();
  repo.write("upstream with spaces.tsx", "<p>unsaved</p>\n");
  const { status, stderr, stdout } = repo.check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /voice {2}\+1 \/ −2/);
  assert.match(stdout, /pages {2}\+1 \/ −1/);
  assert.match(stdout, /Secondfire lines in upstream files {2}\+2 \/ −3/);
  assert.match(stdout, /2 upstream files changed, 2 markers, 1 exception/);
});

test("rejects a changed upstream file that has no markers", (t) => {
  const repo = fixture(t);
  repo.write("upstream with spaces.tsx", "<p>after</p>\n");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(
    stderr,
    /upstream with spaces\.tsx: upstream file changed with no SECONDFIRE marker/,
  );
});

test("recognizes a trailing comment and counts the code line", (t) => {
  const repo = fixture(t);
  repo.write(
    "upstream with spaces.tsx",
    "<p>before</p>\n\nexport const text = 2; // SECONDFIRE: pages\n",
  );
  repo.commit();
  const { status, stderr, stdout } = repo.check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /pages {2}\+1 \/ −1/);
});

test("accepts block, JSX, and trailing markers together", (t) => {
  const repo = fixture(t);
  repo.write(
    "upstream with spaces.tsx",
    "{/* SECONDFIRE: pages */}\n<p>after</p>\n\nexport const text = 2; // SECONDFIRE: voice\n",
  );
  repo.commit();
  const { status, stderr, stdout } = repo.check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /voice {2}\+2 \/ −2/);
  assert.match(stdout, /pages {2}\+1 \/ −1/);
  assert.match(stdout, /2 upstream files changed, 2 markers, 1 exception/);
});

test("refuses a legacy marker and names the rename script", (t) => {
  const repo = fixture(t);
  // Built at run time so this file never holds a legacy marker itself.
  const legacy = ["KO", "ALA"].join("");
  repo.write(
    "upstream with spaces.tsx",
    `<p>after</p>\nexport const a = 1; /* ${legacy}: voice */\n`,
  );
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /upstream with spaces\.tsx:2: rename the KOALA marker to SECONDFIRE\./);
  assert.match(stderr, /Run node scripts\/secondfire\/rename-markers\.mjs/);
});

test("leaves legacy markers inside migrations, which the rename script never edits", (t) => {
  const repo = fixture(t);
  const legacy = ["KO", "ALA"].join("");
  repo.write("ours/migrations/1_old/migration.sql", `-- ${legacy}: voice\n`);
  repo.map("ours/");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 0, stderr);
});

test("refuses the legacy heading for owned files", (t) => {
  const repo = fixture(t);
  repo.write("upstream with spaces.tsx", "// SECONDFIRE: voice\n<p>after</p>\n");
  repo.write("docs/secondfire/MAP.md", "## `voice` — Voice\n### Koala files\n- `ours/code.ts`\n");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /rename "### Koala files" to "### Secondfire files"/);
});

test("rejects unknown features in SECONDFIRE markers", (t) => {
  const repo = fixture(t);
  repo.write("upstream with spaces.tsx", "// SECONDFIRE: unknown\n<p>after</p>\n");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /upstream with spaces\.tsx:1: unknown .* feature "unknown"/);
});

test("rejects a distant block even when another block in the file has a marker", (t) => {
  const original = [
    "export const one = 1;",
    "export const two = 2;",
    "export const three = 3;",
    "export const four = 4;",
    "export const five = 5;",
    "",
  ].join("\n");
  const repo = fixture(t, { original });
  repo.write(
    "upstream with spaces.tsx",
    `// SECONDFIRE: voice\n${original}export const extra = 6;\n`,
  );
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(
    stderr,
    /upstream with spaces\.tsx:7: upstream block changed with no SECONDFIRE marker/,
  );
});

test("accepts a marker near a deletion-only block", (t) => {
  const before = "// SECONDFIRE: voice\nexport const one = 1;\nexport const two = 2;\n";
  const after = "export const four = 4;\n";
  const repo = fixture(t, { original: `${before}export const three = 3;\n${after}` });
  repo.write("upstream with spaces.tsx", before + after);
  repo.commit();
  const { status, stderr, stdout } = repo.check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /voice {2}\+1 \/ −2/);
});

test("rejects unknown features in markers and exceptions", (t) => {
  const repo = fixture(t);
  repo.write("upstream with spaces.tsx", "// SECONDFIRE: unknown\n<p>after</p>\n");
  repo.map("ours/code.ts", "other");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /upstream with spaces\.tsx:1: unknown SECONDFIRE feature "unknown"/);
  assert.match(stderr, /package\.json: exception uses unknown feature "other"/);
});

test("rejects a Secondfire path missing from the commit", (t) => {
  const repo = fixture(t);
  repo.map("ours/missing.ts");
  repo.commit();
  repo.write("ours/missing.ts", "export {};\n");
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /Secondfire file or directory missing in HEAD: ours\/missing\.ts/);
});

test("fetches only the pinned upstream tree after a squash and leaves refs alone", (t) => {
  const source = fixture(t, { original: "pinned" });
  const pin = source.git("rev-parse", "HEAD");
  source.write("upstream with spaces.tsx", "later");
  source.commit();

  const repo = fixture(t);
  repo.git("config", `url.${source.cwd}.insteadOf`, "https://github.com/elie222/rakazo.git");
  repo.write("docs/secondfire/UPSTREAM", `${pin}\n`);
  repo.write("upstream with spaces.tsx", "pinned");
  repo.commit();
  const refs = repo.git("show-ref");
  const { status, stderr } = repo.check();
  assert.equal(status, 0, stderr);
  assert.equal(repo.git("show-ref"), refs);
  assert.equal(repo.git("show", `${pin}:upstream with spaces.tsx`), "pinned");
  assert.ok(!readdirSync(join(repo.cwd, ".git")).includes("FETCH_HEAD"));
});

test("reports a missing upstream commit", (t) => {
  const repo = fixture(t);
  repo.write("docs/secondfire/UPSTREAM", "ffffffffffffffffffffffffffffffffffffffff\n");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /Fetch Git history before the check/);
});
