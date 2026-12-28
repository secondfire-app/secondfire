import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gitEnvironment } from "../git-environment.mjs";

const script = fileURLToPath(new URL("../secondfire/rename-markers.mjs", import.meta.url));
const ratchet = readFileSync(new URL("./secondfire-rename-ratchet.mjs", import.meta.url), "utf8");
// Built at run time so this file never holds a legacy marker the map check would refuse.
const OLD = ["KO", "ALA"].join("");
const compose = (marker) => `KOALA_PILOT: \${KOALA_PILOT:-} # ${marker}: install\n`;
const migration =
  "packages/db/prisma/migrations/20270130250000_koala_chat_send_queue/migration.sql";

function oldBranch(t) {
  const cwd = mkdtempSync(join(tmpdir(), "secondfire-rename-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const options = { cwd, env: gitEnvironment(), encoding: "utf8" };
  const git = (...args) => execFileSync("git", args, options).trim();
  const write = (path, content) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  const read = (path) => readFileSync(join(cwd, path), "utf8");
  const commit = () => {
    git("add", ".");
    git(
      "-c",
      "user.name=Rename Test",
      "-c",
      "user.email=rename@example.test",
      "commit",
      "-qm",
      "t",
    );
  };
  git("init", "-q");
  write(
    "docs/koala/MAP.md",
    [
      "### Koala files",
      "- `scripts/koala/check-map.mjs`",
      "- `packages/koala-pilot/src/a.ts`",
      `Legacy \`${OLD}:\` markers and \`@secondfire/koala-pilot\` stay.`,
      "",
    ].join("\n"),
  );
  write("docs/koala/UPSTREAM", "abc\n");
  symlinkSync("UPSTREAM", join(cwd, "docs/koala/ORIGINALE"));
  symlinkSync("docs", join(cwd, "linked-docs"));
  write("scripts/koala/check-map.mjs", 'const mapPath = "docs/koala/MAP.md";\n');
  write(
    "scripts/checks/koala-map.test.mjs",
    'new URL("../koala/check-map.mjs", import.meta.url);\n',
  );
  write(
    ".github/workflows/koala-checks.yml",
    "run: node --test scripts/checks/koala-rename-ratchet.test.mjs scripts/checks/koala-map.test.mjs\n",
  );
  write(
    "package.json",
    '{ "scripts": { "koala:check-map": "node scripts/koala/check-map.mjs" } }\n',
  );
  write(
    "src/hook.ts",
    `// ${OLD}: voice\nexport const a = 1; // ${OLD}: voice\nconst b = f() /* ${OLD}: voice */;\n`,
  );
  write("compose.yml", compose(OLD));
  write(migration, `-- See docs/koala/chat-send-queue.md\n-- ${OLD}: memory\n`);
  write("scripts/checks/koala-rename-ratchet.mjs", ratchet);
  write(
    "scripts/checks/koala-rename-ratchet.baseline.json",
    `${JSON.stringify({ "compose.yml": 9, "docs/koala/MAP.md": 9, "scripts/koala/check-map.mjs": 9 })}\n`,
  );
  commit();
  return {
    cwd,
    git,
    read,
    write,
    commit,
    rename: () => spawnSync(process.execPath, [script], options),
    ratchet: () =>
      spawnSync(process.execPath, ["scripts/checks/secondfire-rename-ratchet.mjs"], options),
  };
}

test("moves the map, the check and their tests and renames references and markers", (t) => {
  const repo = oldBranch(t);
  const { status, stderr, stdout } = repo.rename();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /Moved 8 files, staged 11 files and renamed 4 markers/);
  assert.deepEqual(repo.git("ls-files").split("\n").sort(), [
    ".github/workflows/secondfire-checks.yml",
    "compose.yml",
    "docs/secondfire/MAP.md",
    "docs/secondfire/ORIGINALE",
    "docs/secondfire/UPSTREAM",
    "linked-docs",
    "package.json",
    migration,
    "scripts/checks/secondfire-map.test.mjs",
    "scripts/checks/secondfire-rename-ratchet.baseline.json",
    "scripts/checks/secondfire-rename-ratchet.mjs",
    "scripts/secondfire/check-map.mjs",
    "src/hook.ts",
  ]);
  assert.equal(repo.git("diff", "--name-only"), "", "the result is staged");
  assert.equal(readlinkSync(join(repo.cwd, "docs/secondfire/ORIGINALE")), "UPSTREAM");
  assert.equal(
    repo.read("docs/secondfire/MAP.md"),
    [
      "### Secondfire files",
      "- `scripts/secondfire/check-map.mjs`",
      "- `packages/koala-pilot/src/a.ts`",
      `Legacy \`${OLD}:\` markers and \`@secondfire/koala-pilot\` stay.`,
      "",
    ].join("\n"),
  );
  assert.equal(
    repo.read("scripts/secondfire/check-map.mjs"),
    'const mapPath = "docs/secondfire/MAP.md";\n',
  );
  assert.equal(
    repo.read("scripts/checks/secondfire-map.test.mjs"),
    'new URL("../secondfire/check-map.mjs", import.meta.url);\n',
  );
  assert.equal(
    repo.read(".github/workflows/secondfire-checks.yml"),
    "run: node --test scripts/checks/secondfire-rename-ratchet.test.mjs scripts/checks/secondfire-map.test.mjs\n",
  );
  assert.equal(
    repo.read("package.json"),
    '{ "scripts": { "secondfire:check-map": "node scripts/secondfire/check-map.mjs" } }\n',
  );
  assert.equal(
    repo.read("src/hook.ts"),
    "// SECONDFIRE: voice\nexport const a = 1; // SECONDFIRE: voice\nconst b = f() /* SECONDFIRE: voice */;\n",
  );
  assert.equal(repo.read("compose.yml"), compose("SECONDFIRE"));
  assert.equal(repo.read(migration), `-- See docs/koala/chat-send-queue.md\n-- ${OLD}: memory\n`);
  // Entries follow the moved files and drop to the current counts; none is added or raised.
  assert.deepEqual(
    JSON.parse(repo.read("scripts/checks/secondfire-rename-ratchet.baseline.json")),
    {
      "compose.yml": 2,
      "docs/secondfire/MAP.md": 3,
    },
  );
  const ratchetRun = repo.ratchet();
  assert.equal(ratchetRun.status, 0, ratchetRun.stderr);
});

test("changes nothing when run again", (t) => {
  const repo = oldBranch(t);
  assert.equal(repo.rename().status, 0);
  repo.commit();
  const head = repo.git("rev-parse", "HEAD");
  const again = repo.rename();
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /Nothing to rename\./);
  assert.equal(repo.git("status", "--porcelain"), "");
  assert.equal(repo.git("rev-parse", "HEAD"), head);
});

test("refuses to run over uncommitted changes", (t) => {
  const repo = oldBranch(t);
  repo.write("src/hook.ts", `// ${OLD}: voice\n`);
  const { status, stderr } = repo.rename();
  assert.equal(status, 1);
  assert.match(stderr, /Commit or set aside tracked changes first/);
  assert.equal(repo.read("src/hook.ts"), `// ${OLD}: voice\n`);
  assert.equal(
    repo.git("ls-files", "docs"),
    "docs/koala/MAP.md\ndocs/koala/ORIGINALE\ndocs/koala/UPSTREAM",
  );
});
