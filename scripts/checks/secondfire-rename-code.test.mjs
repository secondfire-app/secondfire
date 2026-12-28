import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gitEnvironment } from "../git-environment.mjs";

const script = fileURLToPath(new URL("../secondfire/rename-code.mjs", import.meta.url));
const ratchet = readFileSync(new URL("./secondfire-rename-ratchet.mjs", import.meta.url), "utf8");
const migration = "packages/koala-pilot/migrations/20270130060000_koala_memory/migration.sql";
const route = "apps/mobile/app/(settings)/(koala)/koala-info.tsx";
const computer = "infra/sandboxes/computer/koala-desktop/start-desktop";

const before = {
  "packages/koala-pilot/package.json": `${JSON.stringify({
    name: "@secondfire/koala-pilot",
    exports: {
      "./memory/arkbrain-koala-memory": "./src/memory/arkbrain-koala-memory.ts",
      "./runtime": "./src/runtime.ts",
    },
  })}\n`,
  "packages/koala-pilot/src/memory/arkbrain-koala-memory.ts": [
    "// koalaMemoryStore keeps the koala_memory_rows table.",
    'export const koalaMemoryStore = { koalaMemory: true, table: "koala_memory_rows" };',
    "export function readKoalaMemory({ koalaMemory }: { koalaMemory: boolean }) {",
    '  return koalaMemory ? process.env.KOALA_PILOT : "/api/koala-pilot/memory";',
    "}",
    "",
  ].join("\n"),
  "packages/koala-pilot/src/runtime.ts": [
    'import * as memory from "./memory/arkbrain-koala-memory.js";',
    'import { readKoalaMemory } from "./memory/arkbrain-koala-memory.js";',
    "export const koalaRuntime = () =>",
    "  readKoalaMemory({ koalaMemory: memory.koalaMemoryStore.koalaMemory });",
    "",
  ].join("\n"),
  "packages/koala-pilot/src/runtime.test.ts": [
    'import * as memory from "./memory/arkbrain-koala-memory.js";',
    'vi.spyOn(memory, "readKoalaMemory");',
    "",
  ].join("\n"),
  [migration]: "CREATE TABLE koala_memory_rows ();\n",
  "apps/web/src/koala-face.tsx": [
    "export function KoalaFace(props: { koalaColor: string }) {",
    '  return <span className="koala-face">Koala {props.koalaColor}</span>;',
    "}",
    "",
  ].join("\n"),
  "apps/web/src/page.tsx": [
    'import { readKoalaMemory } from "@secondfire/koala-pilot/memory/arkbrain-koala-memory";',
    'import { koalaRuntime } from "@secondfire/koala-pilot/runtime";',
    'import { useKoalaPicker } from "koala-picker";',
    'import { KoalaFace } from "./koala-face";',
    "export function Page() {",
    "  useKoalaPicker();",
    "  const koalaMemory = Boolean(koalaRuntime());",
    "  readKoalaMemory({ koalaMemory });",
    '  return <KoalaFace koalaColor="koala-tile" />;',
    "}",
    "",
  ].join("\n"),
  "apps/mobile/koala-app-config.cjs": [
    "function withKoalaMobileConfig(root) {",
    "  return root;",
    "}",
    "module.exports = { withKoalaMobileConfig };",
    "",
  ].join("\n"),
  "apps/mobile/config.test.ts": [
    'const { withKoalaMobileConfig } = require("./koala-app-config.cjs") as {',
    "  withKoalaMobileConfig: (root: string) => string;",
    "};",
    'vi.mock("./koala-app-config.cjs", () => ({ withKoalaMobileConfig: vi.fn() }));',
    "",
  ].join("\n"),
  [route]: 'import { withKoalaMobileConfig } from "../../../koala-app-config.cjs";\n',
  [computer]: "exec /opt/koala-desktop/run apps/koala-pilot/theme.json\n",
  "apps/desktop/main.ts": [
    'const icons = path.resolve(app.getAppPath(), "../../packages/koala-pilot/src");',
    'const theme = path.join(root, "apps", "koala-pilot", "theme.json");',
    "",
  ].join("\n"),
  "apps/koala-pilot/package.json": `${JSON.stringify({
    name: "@secondfire/koala-pilot-guide",
    dependencies: { "@secondfire/koala-pilot": "workspace:*" },
  })}\n`,
  "apps/koala-pilot/theme.json": "{}\n",
  "apps/koala-pilot/downloads.caddy": "file_server\n",
  "apps/koala-pilot/docker-compose.pilot.yml": [
    "services:",
    "  caddy:",
    "    volumes:",
    "      - ../../apps/koala-pilot/downloads.caddy:/etc/caddy/koala-desktop-downloads/a.caddy:ro",
    "    environment:",
    "      RAKAZO_THEME: /app/apps/koala-pilot/theme.json",
    "      KOALA_PILOT: $KOALA_PILOT",
    "",
  ].join("\n"),
  "pnpm-lock.yaml": [
    "importers:",
    "",
    "  apps/koala-pilot:",
    "    dependencies:",
    "      '@secondfire/koala-pilot':",
    "        specifier: workspace:*",
    "        version: link:../../packages/koala-pilot",
    "",
  ].join("\n"),
  "docs/MAP.md": [
    "- `packages/koala-pilot/src/runtime.ts` exports `koalaRuntime` and reads `koalaMemory`.",
    "- [Theme](../apps/koala-pilot/theme.json). Koala Manager publishes Koala.",
    "",
  ].join("\n"),
  "scripts/checks/secondfire-rename-ratchet.mjs": ratchet,
  "scripts/checks/secondfire-rename-ratchet.baseline.json": `${JSON.stringify({
    "docs/MAP.md": 50,
    "packages/koala-pilot/src/runtime.ts": 50,
  })}\n`,
};

const after = {
  "packages/secondfire/package.json": `${JSON.stringify({
    name: "@secondfire/secondfire",
    exports: {
      "./memory/arkbrain-secondfire-memory": "./src/memory/arkbrain-secondfire-memory.ts",
      "./runtime": "./src/runtime.ts",
    },
  })}\n`,
  "packages/secondfire/src/memory/arkbrain-secondfire-memory.ts": [
    "// secondfireMemoryStore keeps the koala_memory_rows table.",
    'export const secondfireMemoryStore = { koalaMemory: true, table: "koala_memory_rows" };',
    "export function readSecondfireMemory({ koalaMemory: secondfireMemory }: { koalaMemory: boolean }) {",
    '  return secondfireMemory ? process.env.KOALA_PILOT : "/api/koala-pilot/memory";',
    "}",
    "",
  ].join("\n"),
  "packages/secondfire/src/runtime.ts": [
    'import * as memory from "./memory/arkbrain-secondfire-memory.js";',
    'import { readSecondfireMemory } from "./memory/arkbrain-secondfire-memory.js";',
    "export const secondfireRuntime = () =>",
    "  readSecondfireMemory({ koalaMemory: memory.secondfireMemoryStore.koalaMemory });",
    "",
  ].join("\n"),
  "packages/secondfire/src/runtime.test.ts": [
    'import * as memory from "./memory/arkbrain-secondfire-memory.js";',
    'vi.spyOn(memory, "readSecondfireMemory");',
    "",
  ].join("\n"),
  "packages/secondfire/migrations/20270130060000_koala_memory/migration.sql":
    "CREATE TABLE koala_memory_rows ();\n",
  "apps/web/src/secondfire-face.tsx": [
    "export function SecondfireFace(props: { koalaColor: string }) {",
    '  return <span className="koala-face">Koala {props.koalaColor}</span>;',
    "}",
    "",
  ].join("\n"),
  "apps/web/src/page.tsx": [
    'import { readSecondfireMemory } from "@secondfire/secondfire/memory/arkbrain-secondfire-memory";',
    'import { secondfireRuntime } from "@secondfire/secondfire/runtime";',
    'import { useKoalaPicker } from "koala-picker";',
    'import { SecondfireFace } from "./secondfire-face";',
    "export function Page() {",
    "  useKoalaPicker();",
    "  const secondfireMemory = Boolean(secondfireRuntime());",
    "  readSecondfireMemory({ koalaMemory: secondfireMemory });",
    '  return <SecondfireFace koalaColor="koala-tile" />;',
    "}",
    "",
  ].join("\n"),
  "apps/mobile/secondfire-app-config.cjs": [
    "function withSecondfireMobileConfig(root) {",
    "  return root;",
    "}",
    "module.exports = { withSecondfireMobileConfig };",
    "",
  ].join("\n"),
  "apps/mobile/config.test.ts": [
    'const { withSecondfireMobileConfig } = require("./secondfire-app-config.cjs") as {',
    "  withSecondfireMobileConfig: (root: string) => string;",
    "};",
    'vi.mock("./secondfire-app-config.cjs", () => ({ withSecondfireMobileConfig: vi.fn() }));',
    "",
  ].join("\n"),
  [route]: 'import { withSecondfireMobileConfig } from "../../../secondfire-app-config.cjs";\n',
  [computer]: before[computer],
  "apps/desktop/main.ts": [
    'const icons = path.resolve(app.getAppPath(), "../../packages/secondfire/src");',
    'const theme = path.join(root, "apps", "koala-pilot", "theme.json");',
    "",
  ].join("\n"),
  "apps/secondfire/package.json": `${JSON.stringify({
    name: "@secondfire/secondfire-guide",
    dependencies: { "@secondfire/secondfire": "workspace:*" },
  })}\n`,
  "apps/secondfire/theme.json": "{}\n",
  "apps/secondfire/downloads.caddy": "file_server\n",
  "apps/secondfire/docker-compose.pilot.yml": [
    "services:",
    "  caddy:",
    "    volumes:",
    "      - ../../apps/secondfire/downloads.caddy:/etc/caddy/koala-desktop-downloads/a.caddy:ro",
    "    environment:",
    "      RAKAZO_THEME: /app/apps/secondfire/theme.json",
    "      KOALA_PILOT: $KOALA_PILOT",
    "",
  ].join("\n"),
  "pnpm-lock.yaml": [
    "importers:",
    "",
    "  apps/secondfire:",
    "    dependencies:",
    "      '@secondfire/secondfire':",
    "        specifier: workspace:*",
    "        version: link:../../packages/secondfire",
    "",
  ].join("\n"),
  "docs/MAP.md": [
    "- `packages/secondfire/src/runtime.ts` exports `secondfireRuntime` and reads `koalaMemory`.",
    "- [Theme](../apps/secondfire/theme.json). Koala Manager publishes Koala.",
    "",
  ].join("\n"),
  "scripts/checks/secondfire-rename-ratchet.mjs": ratchet,
};

function oldBranch(t) {
  const cwd = mkdtempSync(join(tmpdir(), "secondfire-rename-code-"));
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
  for (const [path, content] of Object.entries(before)) write(path, content);
  commit();
  return {
    git,
    read,
    write,
    commit,
    rename: () => spawnSync(process.execPath, [script], options),
  };
}

test("moves packages and files and renames symbols, keeping data, routes and computers", (t) => {
  const repo = oldBranch(t);
  const { status, stderr, stdout } = repo.rename();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Moved 11 files, staged 18 files and renamed 6 symbols\./);
  // A folder named in pieces is left alone and reported for a look by hand.
  assert.match(stdout, /Check them by hand:\n {2}apps\/desktop\/main\.ts:2$/m);
  assert.equal(repo.git("diff", "--name-only"), "", "the result is staged");
  const baseline = "scripts/checks/secondfire-rename-ratchet.baseline.json";
  assert.deepEqual(
    repo.git("ls-files").split("\n").sort(),
    [...Object.keys(after), baseline].sort(),
  );
  for (const [path, content] of Object.entries(after)) assert.equal(repo.read(path), content, path);
  // Entries follow the moved files and drop to the current counts; none is added or raised.
  assert.deepEqual(JSON.parse(repo.read(baseline)), {
    "docs/MAP.md": 2,
    "packages/secondfire/src/runtime.ts": 2,
  });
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
  repo.write("apps/web/src/page.tsx", "export {};\n");
  const { status, stderr } = repo.rename();
  assert.equal(status, 1);
  assert.match(stderr, /Commit or set aside tracked changes first/);
  assert.ok(repo.git("ls-files", "packages").includes("packages/koala-pilot/package.json"));
});

test("refuses a move onto a file that already exists", (t) => {
  const repo = oldBranch(t);
  repo.write("apps/web/src/secondfire-face.tsx", "export {};\n");
  repo.commit();
  const { status, stderr } = repo.rename();
  assert.equal(status, 1);
  assert.match(
    stderr,
    /Both apps\/web\/src\/koala-face\.tsx and apps\/web\/src\/secondfire-face\.tsx exist/,
  );
  assert.ok(repo.git("ls-files", "apps/web").includes("apps/web/src/koala-face.tsx"));
});
