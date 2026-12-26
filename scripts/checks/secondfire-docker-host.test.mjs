import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { inventedInstall, root, shell } from "./secondfire-guide-shell.mjs";

// Stands for Docker: it answers the questions about the host and writes down every command.
const DOCKER = `#!/bin/sh
echo "$*" >> "$FAKE_DIR/log"
case "$*" in context*|info*) ;; *) [ -z "$FAKE_INSTALL" ] || exec "$FAKE_INSTALL" "$@" ;; esac
case "$*" in
  "context show") echo "\${DOCKER_CONTEXT:-chosen}" ;;
  "context inspect"*) echo unix:///invented.sock ;;
  info*) echo invented-host ;;
  "ps -a"*) echo "$FAKE_PS" ;;
  "volume ls"*) echo "$FAKE_VOLUME" ;;
  "network ls"*) echo "$FAKE_NETWORK" ;;
  *) echo "unexpected: docker $*" >&2; exit 1 ;;
esac
`;

function run(command, args, extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "docker-host-"));
  try {
    writeFileSync(path.join(dir, "docker"), DOCKER);
    chmodSync(path.join(dir, "docker"), 0o755);
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^(DOCKER_|EXPECT_DOCKER$)/.test(key)),
    );
    const result = spawnSync(command, args, {
      cwd: root,
      encoding: "utf8",
      env: { ...env, PATH: `${dir}:${env.PATH}`, FAKE_DIR: dir, ...extra },
    });
    const log = path.join(dir, "log");
    const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
    return { ...result, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the database rehearsal starts nothing on a Docker that was not named", () => {
  for (const extra of [{}, { EXPECT_DOCKER: "another-host" }]) {
    const { status, stderr, calls } = run(
      process.execPath,
      ["scripts/secondfire/check-database.mjs"],
      extra,
    );
    assert.equal(status, 1);
    assert.match(stderr, /Pass --expect-docker|not of "another-host"/);
    assert.deepEqual(
      calls.filter((call) => !/^(context|info)/.test(call)),
      [],
    );
  }
});

test("the full rehearsal refuses a Docker that already has an install", () => {
  const { project } = JSON.parse(
    run(process.execPath, [
      "--input-type=module",
      "-e",
      'import { PREVIOUS } from "./scripts/secondfire/rehearsal/previous-install.mjs"; console.log(JSON.stringify(PREVIOUS));',
    ]).stdout,
  );
  const start = (extra) =>
    run(process.execPath, ["scripts/secondfire/rehearsal/run.mjs", "before-reopening"], {
      ...{ CI: "1", EXPECT_DOCKER: "invented-host", ...extra },
    });
  for (const [extra, found] of [
    [{ FAKE_PS: "secondfire-app " }, "container secondfire-app"],
    [{ FAKE_PS: `renamed ${project}` }, "container renamed"],
    [{ FAKE_VOLUME: `other_data other\n${project}_postgres ` }, `volume ${project}_postgres`],
    [{ FAKE_VOLUME: "secondfire-cutover " }, "volume secondfire-cutover"],
    [{ FAKE_NETWORK: "bridge \nsecondfire_edge secondfire" }, "network secondfire_edge"],
  ]) {
    const { status, stderr, calls } = start(extra);
    assert.equal(status, 1);
    assert.ok(stderr.includes(`already on this Docker: ${found}. Nothing was changed.`), stderr);
    assert.ok(calls.every((call) => /^(context|info|ps -a|(volume|network) ls)/.test(call)));
  }
  // Names of something else do not stop it: it goes on to ask for its next setting.
  const clean = start({ FAKE_PS: "secondfires other", FAKE_NETWORK: "bridge \nhost " });
  assert.match(clean.stderr, /Set REHEARSAL_DIR/);
});

test("an empty DOCKER_HOST counts as none", () => {
  const { stdout } = run(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import { expectDocker } from "./scripts/secondfire/cutover-lib.mjs"; expectDocker("invented-host");',
    ],
    { DOCKER_HOST: "" },
  );
  assert.match(stdout, /\(context chosen, unix:\/\/\/invented\.sock\)/);
});

test("the shell of the guide keeps its Docker context", () => {
  const install = mkdtempSync(path.join(tmpdir(), "docker-host-install-"));
  try {
    const { bin, old, env } = inventedInstall(install);
    const values = "PREVIOUS OLD_PRESET NEW_HOST OLD_HOST NEW_ENV BACKUP"
      .split(" ")
      .map((name) => `${name}=invented-host\n`)
      .join("");
    const script = `set -euo pipefail\nDOCKER_NAME=invented-host\nNEW=.\nTOOLS=.\nOLD='${old}'\nOLD_ENV='${env}'\n${values}${shell}\nsh -c 'echo "context: \${DOCKER_CONTEXT-none}"'`;
    const context = (extra) =>
      run("bash", ["-c", script], { FAKE_INSTALL: `${bin}/docker`, ...extra }).stdout;
    assert.match(context({}), /OK\ncontext: chosen\n/);
    assert.match(context({ DOCKER_HOST: "" }), /OK\ncontext: chosen\n/);
    assert.match(context({ DOCKER_HOST: "tcp://invented" }), /OK\ncontext: none\n/);
  } finally {
    rmSync(install, { recursive: true });
  }
});

test("returning to the previous Compose command uses the same ownership fix as opening", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "legacy-stack-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = path.join(dir, "compose");
  const original = "find /data ! ( -user 1000 -group 1000 ) -exec chown -h 1000:1000 {} +".split(
    " ",
  );
  writeFileSync(
    fake,
    `#!/bin/sh
case "$*" in
  *--services) echo data-init ;;
  *docker-compose.data-init.yml*) echo '{"services":{"data-init":{"image":"helper"}}}' ;;
  *) echo '{"services":{"data-init":{"command":${JSON.stringify(original)}}}}' ;;
esac
`,
    { mode: 0o755 },
  );
  const result = run(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { loadStack } from "./scripts/secondfire/cutover-lib.mjs";
    const stack = loadStack(["old.yml"]);
    console.log(stack.services["data-init"].image);
  `,
    ],
    { FAKE_INSTALL: fake },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "helper");
});
