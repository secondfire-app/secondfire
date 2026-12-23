#!/usr/bin/env node
// End-to-end disposable Docker rehearsal of the Tappa 6 cutover scripts.
// Uses unique project names and small local images (postgres:18, debian:trixie-slim)
// so it never touches other containers or volumes. Cleans up everything in finally.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  computeVolumeManifest,
  IN_PROGRESS_MARKER,
  inspectVolumeLabels,
  volumeExists,
} from "./cutover-lib.mjs";

const suffix = `${process.pid}-${Date.now().toString(36)}`;
const oldProject = `sf-cutover-old-${suffix}`;
const newProject = `sf-cutover-new-${suffix}`;
const helperImage = process.env.SECONDFIRE_CUTOVER_HELPER_IMAGE || "debian:trixie-slim";
const pgImage = process.env.SECONDFIRE_CUTOVER_PG_IMAGE || "postgres:18";
const secretSentinel = `sentinel-secret-${suffix}`;

const workDir = mkdtempSync(path.join(tmpdir(), `sf-cutover-${suffix}-`));
const composeFile = path.join(workDir, "docker-compose.yml");
const envFile = path.join(workDir, ".env");

const composeYaml = `
services:
  postgres:
    image: ${pgImage}
    environment:
      POSTGRES_USER: \${POSTGRES_USER}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      POSTGRES_DB: \${POSTGRES_DB}
    volumes:
      - pgdata:/var/lib/postgresql
    networks:
      - data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U \${POSTGRES_USER} -d \${POSTGRES_DB}"]
      interval: 1s
      timeout: 3s
      retries: 30
  app:
    image: ${helperImage}
    command: ["sh", "-c", "sleep infinity"]
    volumes:
      - appdata:/data
    networks:
      edge:
        aliases: [stack-caddy]

volumes:
  pgdata:
  appdata:

networks:
  data:
    internal: true
  edge:
`;

const envContents = [
  `RAKAZO_IMAGE=secondfire/app`,
  `RAKAZO_IMAGE_TAG=rehearsal`,
  `POSTGRES_USER=rehearsal_owner`,
  `POSTGRES_PASSWORD=${secretSentinel}`,
  `POSTGRES_APP_PASSWORD=${secretSentinel}`,
  `POSTGRES_DB=rehearsal_db`,
  `SANDBOX_SUPERVISOR_TOKEN=${secretSentinel}`,
  `SCREEN_PROXY_SECRET=${secretSentinel}`,
  `SECONDFIRE_PILOT=1`,
].join("\n");

writeFileSync(composeFile, composeYaml, "utf8");
writeFileSync(envFile, `${envContents}\n`, { mode: 0o600 });

function runNode(script, args, { expectFail = false } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    maxBuffer: 32 << 20,
  });
  const combined = `${result.stdout || ""}\n${result.stderr || ""}`;
  assert.ok(
    !combined.includes(secretSentinel),
    `${script} leaked an environment value into output!`,
  );
  if (expectFail) {
    assert.notEqual(result.status, 0, `Expected ${script} to fail, but it succeeded:\n${combined}`);
  } else {
    assert.equal(result.status, 0, `${script} failed:\n${combined}`);
  }
  return combined;
}

function compose(project, extra) {
  return execFileSync(
    "docker",
    ["compose", "--project-name", project, "--env-file", envFile, "-f", composeFile, ...extra],
    { encoding: "utf8" },
  ).trim();
}

function psql(project, sql) {
  return compose(project, [
    "exec",
    "-T",
    "postgres",
    "psql",
    "-XAtq",
    "-v",
    "ON_ERROR_STOP=1",
    "-U",
    "rehearsal_owner",
    "-d",
    "rehearsal_db",
    "-c",
    sql,
  ]);
}

function appExec(project, cmd) {
  return compose(project, ["exec", "-T", "app", "sh", "-eu", "-c", cmd]);
}

const commonArgs = [
  "--source-project",
  oldProject,
  "--target-project",
  newProject,
  "--env-file",
  envFile,
  "-f",
  composeFile,
  "--helper-image",
  helperImage,
];

const serviceArgs = ["--service", "postgres", "--service", "app"];

try {
  // 1. Seed old project with invented DB rows and appdata files/symlink.
  console.log("1. Starting disposable source project and seeding invented data...");
  compose(oldProject, ["up", "-d", "--no-build", "--pull", "never", "--wait", "postgres", "app"]);
  psql(
    oldProject,
    "CREATE TABLE rehearsal_notes (id serial PRIMARY KEY, label text NOT NULL); INSERT INTO rehearsal_notes (label) VALUES ('initial-nora'), ('initial-ada');",
  );
  appExec(
    oldProject,
    "mkdir -p /data/nested && printf 'alpha-v1\\n' > /data/nested/doc.txt && ln -s nested/doc.txt /data/current.txt",
  );

  // 2. Preflight checks (read-only, never prints secret values).
  console.log("2. Running cutover-preflight.mjs...");
  const preflightOut = runNode("scripts/secondfire/cutover-preflight.mjs", [
    "--source-project",
    oldProject,
    "--target-project",
    newProject,
    "--env-file",
    envFile,
    "-f",
    composeFile,
    "--min-free-gb",
    "1",
  ]);
  assert.match(preflightOut, /Pre-flight checks passed/);

  // 3. Dry-run by default: refuses running stack on copy, and once stopped creates NOTHING.
  console.log("3. Checking fail-fast on running source and dry-run default...");
  runNode("scripts/secondfire/cutover-copy-volumes.mjs", [...commonArgs, "--apply"], {
    expectFail: true,
  });
  compose(oldProject, ["down"]);

  const dryCopy = runNode("scripts/secondfire/cutover-copy-volumes.mjs", commonArgs);
  assert.match(dryCopy, /\[dry-run\]/);
  assert.equal(volumeExists(`${newProject}_pgdata`), false);
  assert.equal(volumeExists(`${newProject}_appdata`), false);

  const drySwitch = runNode("scripts/secondfire/cutover-switch.mjs", [
    ...commonArgs,
    ...serviceArgs,
  ]);
  assert.match(drySwitch, /\[dry-run\]/);

  // 4. First forward cutover: copy + label verification + switch.
  console.log("4. Running first forward cutover (copy + verify + switch)...");
  runNode("scripts/secondfire/cutover-copy-volumes.mjs", [...commonArgs, "--apply"]);
  for (const shortName of ["pgdata", "appdata"]) {
    const labels = inspectVolumeLabels(`${newProject}_${shortName}`);
    assert.equal(labels["com.docker.compose.project"], newProject);
    assert.equal(labels["com.docker.compose.volume"], shortName);
  }
  runNode("scripts/secondfire/cutover-switch.mjs", [...commonArgs, ...serviceArgs, "--apply"]);
  assert.equal(
    psql(newProject, "SELECT string_agg(label, ',' ORDER BY id) FROM rehearsal_notes;"),
    "initial-nora,initial-ada",
  );
  assert.equal(appExec(newProject, "cat /data/current.txt"), "alpha-v1");
  // Old volumes must remain intact.
  assert.equal(volumeExists(`${oldProject}_pgdata`), true);
  assert.equal(volumeExists(`${oldProject}_appdata`), true);

  // 5. Rollback BEFORE reopen (uses untouched old volumes), then switch forward again.
  console.log("5. Testing rollback before-reopen...");
  const dryRollback = runNode("scripts/secondfire/cutover-rollback.mjs", [
    "--mode",
    "before-reopen",
    ...commonArgs,
    ...serviceArgs,
  ]);
  assert.match(dryRollback, /\[dry-run\]/);
  runNode("scripts/secondfire/cutover-rollback.mjs", [
    "--mode",
    "before-reopen",
    ...commonArgs,
    ...serviceArgs,
    "--apply",
  ]);
  assert.equal(
    psql(oldProject, "SELECT string_agg(label, ',' ORDER BY id) FROM rehearsal_notes;"),
    "initial-nora,initial-ada",
  );
  assert.equal(appExec(oldProject, "cat /data/current.txt"), "alpha-v1");

  // Re-open on new project and perform NEW WRITES after reopen.
  compose(oldProject, ["down"]);
  runNode("scripts/secondfire/cutover-copy-volumes.mjs", [...commonArgs, "--apply"]);
  runNode("scripts/secondfire/cutover-switch.mjs", [...commonArgs, ...serviceArgs, "--apply"]);

  console.log("6. Performing new writes after reopen on new project...");
  psql(newProject, "INSERT INTO rehearsal_notes (label) VALUES ('after-reopen-ivo');");
  appExec(newProject, "printf 'beta-v2\\n' > /data/nested/after-reopen.txt");

  // 7. Rollback AFTER reopen: must preserve new writes on old project!
  console.log("7. Testing rollback after-reopen (preserving new writes)...");
  runNode("scripts/secondfire/cutover-rollback.mjs", [
    "--mode",
    "after-reopen",
    ...commonArgs,
    ...serviceArgs,
    "--apply",
  ]);
  assert.equal(
    psql(oldProject, "SELECT string_agg(label, ',' ORDER BY id) FROM rehearsal_notes;"),
    "initial-nora,initial-ada,after-reopen-ivo",
  );
  assert.equal(appExec(oldProject, "cat /data/nested/after-reopen.txt"), "beta-v2");
  // Add one more write on the rolled-back old project to prove the second forward picks it up.
  psql(oldProject, "INSERT INTO rehearsal_notes (label) VALUES ('post-rollback-elena');");
  appExec(oldProject, "printf 'gamma-v3\\n' > /data/nested/post-rollback.txt");

  // 8. Simulate an interrupted copy halfway: target gets marker + truncated data.
  console.log("8. Simulating mid-copy interruption and verifying recovery...");
  compose(oldProject, ["down"]);
  const sourceBeforeInterrupt = computeVolumeManifest(`${oldProject}_appdata`, helperImage);
  execFileSync(
    "docker",
    [
      "run",
      "--rm",
      "--pull",
      "never",
      "--network",
      "none",
      "-v",
      `${newProject}_appdata:/dst:rw`,
      helperImage,
      "sh",
      "-eu",
      "-c",
      `touch /dst/${IN_PROGRESS_MARKER} && rm -rf /dst/nested`,
    ],
    { encoding: "utf8" },
  );
  // Switch MUST refuse when a volume has an unfinished copy marker!
  const refusedSwitch = runNode(
    "scripts/secondfire/cutover-switch.mjs",
    [...commonArgs, ...serviceArgs, "--apply"],
    { expectFail: true },
  );
  assert.match(refusedSwitch, /unfinished copy marker/);
  // Source volume must be 100% untouched.
  const sourceAfterInterrupt = computeVolumeManifest(`${oldProject}_appdata`, helperImage);
  assert.deepEqual(sourceAfterInterrupt, sourceBeforeInterrupt);

  // 9. Second forward cutover recovers cleanly from the interrupted copy!
  console.log("9. Running second forward cutover (recovering from interrupted copy)...");
  runNode("scripts/secondfire/cutover-copy-volumes.mjs", [...commonArgs, "--apply"]);
  runNode("scripts/secondfire/cutover-switch.mjs", [...commonArgs, ...serviceArgs, "--apply"]);
  assert.equal(
    psql(newProject, "SELECT string_agg(label, ',' ORDER BY id) FROM rehearsal_notes;"),
    "initial-nora,initial-ada,after-reopen-ivo,post-rollback-elena",
  );
  assert.equal(appExec(newProject, "cat /data/nested/after-reopen.txt"), "beta-v2");
  assert.equal(appExec(newProject, "cat /data/nested/post-rollback.txt"), "gamma-v3");
  assert.equal(volumeExists(`${oldProject}_pgdata`), true);
  assert.equal(volumeExists(`${oldProject}_appdata`), true);

  console.log("Full Tappa 6 cutover rehearsal passed (forward, writes, before/after rollback, interrupted copy, second forward).");
} finally {
  for (const project of [newProject, oldProject]) {
    spawnSync(
      "docker",
      ["compose", "--project-name", project, "--env-file", envFile, "-f", composeFile, "down", "-v"],
      { stdio: "ignore" },
    );
  }
  rmSync(workDir, { recursive: true, force: true });
}
