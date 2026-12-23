#!/usr/bin/env node
// Pre-flight checks before switching the Compose project, volumes, and network to Secondfire.
// Read-only: never modifies containers, volumes, or files, and never prints env values.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  auditEnvFileKeys,
  freeDiskBytes,
  listProjectContainers,
  listProjectVolumes,
  parseCutoverArgs,
  runCompose,
  runDocker,
} from "./cutover-lib.mjs";

const REQUIRED_ENV_KEYS = [
  "RAKAZO_IMAGE",
  "RAKAZO_IMAGE_TAG",
  "POSTGRES_PASSWORD",
  "POSTGRES_APP_PASSWORD",
  "SANDBOX_SUPERVISOR_TOKEN",
  "SCREEN_PROXY_SECRET",
];

function usage() {
  console.log(`Usage: node scripts/secondfire/cutover-preflight.mjs [options]

Read-only pre-flight checks before the Secondfire Compose/volume/network cutover.
Never prints environment variable values.

Options:
  --source-project <name>      Current Compose project (required)
  --target-project <name>      New Compose project (default: secondfire)
  --env-file <path>            Path to the Compose .env file (required)
  -f, --compose-file <path>    Compose file (repeatable; required)
  --front-door-dir <path>      Optional infra/secondfire-app directory to check
  --legacy-env-prefix <prefix> Optional legacy env key prefix to flag (keys only)
  --min-free-gb <n>            Minimum free disk space in GB (default: 3)
  -h, --help                   Show this help
`);
}

function main() {
  const opts = parseCutoverArgs(process.argv.slice(2), { minFreeGb: 3, legacyEnvPrefix: "" });
  if (opts.help) {
    usage();
    return;
  }
  if (!opts.envFile) throw new Error("Pass --env-file <path>.");
  if (opts.composeFiles.length === 0) throw new Error("Pass at least one -f <compose-file>.");

  const dockerVersion = runDocker(["version", "--format", "{{.Server.Version}}"]);
  const composeVersion = runDocker(["compose", "version", "--short"]);
  console.log(`Docker Engine: ${dockerVersion}`);
  console.log(`Docker Compose: ${composeVersion}`);

  const freeGb = freeDiskBytes("/") / (1024 ** 3);
  console.log(`Free disk space on /: ${freeGb.toFixed(2)} GB (minimum ${opts.minFreeGb} GB)`);
  if (freeGb < opts.minFreeGb) {
    throw new Error(`Insufficient free disk space: ${freeGb.toFixed(2)} GB < ${opts.minFreeGb} GB`);
  }

  // Audit .env keys without ever reading or printing values.
  const { keys, legacyKeys, secondfireKeys } = auditEnvFileKeys(
    opts.envFile,
    opts.legacyEnvPrefix,
  );
  console.log(
    `Environment file keys audited: ${keys.size} total, ${secondfireKeys.length} SECONDFIRE_*, ${legacyKeys.length} legacy`,
  );
  const missingRequired = REQUIRED_ENV_KEYS.filter((k) => !keys.get(k));
  if (missingRequired.length > 0) {
    throw new Error(`Missing or empty required keys in env file: ${missingRequired.join(", ")}`);
  }
  if (legacyKeys.length > 0) {
    console.log(
      `Warning: legacy key names still present (values hidden): ${legacyKeys.join(", ")}`,
    );
  } else {
    console.log("Environment file uses only new SECONDFIRE_* key names.");
  }

  // Validate Compose rendering without printing config (which contains secrets).
  runCompose({
    project: opts.targetProject,
    envFile: opts.envFile,
    composeFiles: opts.composeFiles,
    extra: ["config", "--quiet"],
  });
  console.log(`Compose config --quiet passed for target project "${opts.targetProject}".`);

  const sourceContainers = listProjectContainers(opts.sourceProject);
  const sourceVolumes = listProjectVolumes(opts.sourceProject);
  const targetContainers = listProjectContainers(opts.targetProject);
  const targetVolumes = listProjectVolumes(opts.targetProject);
  console.log(
    `Source project "${opts.sourceProject}": ${sourceContainers.length} container(s), ${sourceVolumes.length} volume(s): ${sourceVolumes.map((v) => v.fullName).join(", ") || "(none)"}`,
  );
  console.log(
    `Target project "${opts.targetProject}": ${targetContainers.length} container(s), ${targetVolumes.length} volume(s): ${targetVolumes.map((v) => v.fullName).join(", ") || "(none)"}`,
  );
  if (sourceVolumes.length === 0) {
    throw new Error(`No volumes found for source project "${opts.sourceProject}".`);
  }

  // Inventory supervisor-managed computer containers (informational).
  const computers = runDocker([
    "ps",
    "-a",
    "--filter",
    "label=rakazo.botId",
    "--format",
    "{{.ID}} {{.Names}} {{.State}}",
  ]);
  const computerCount = computers ? computers.split("\n").length : 0;
  console.log(`Supervisor-managed computer containers found: ${computerCount}`);

  if (opts.frontDoorDir) {
    const fdCompose = path.join(opts.frontDoorDir, "docker-compose.yml");
    if (!existsSync(fdCompose)) {
      throw new Error(`Front-door Compose file not found: ${fdCompose}`);
    }
    const text = readFileSync(fdCompose, "utf8");
    const expectedNet = `${opts.targetProject}_edge`;
    if (!text.includes(`name: ${expectedNet}`)) {
      throw new Error(
        `Front-door Compose file ${fdCompose} does not declare external network "name: ${expectedNet}".`,
      );
    }
    console.log(`Front-door Compose file verified for network "${expectedNet}".`);
  }

  console.log("Pre-flight checks passed. Database name, roles, and passwords remain unchanged.");
}

main();
