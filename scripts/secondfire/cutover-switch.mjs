#!/usr/bin/env node
// Switches the running installation to the target Compose project and updates the front door.
// Refuses if the source project is still running or if any volume copy is incomplete/mismatched.
// Dry-run by default; pass --apply to execute. Never deletes old volumes.
import {
  assertProjectStopped,
  DEFAULT_SERVICES,
  listProjectVolumes,
  parseCutoverArgs,
  runCompose,
  runDocker,
  verifyVolumeMatch,
} from "./cutover-lib.mjs";

function usage() {
  console.log(`Usage: node scripts/secondfire/cutover-switch.mjs [options]

Verifies every copied volume and starts the target Compose project (and optional front door).
Dry-run by default; pass --apply to execute. Never deletes old volumes.

Options:
  --apply                      Actually start the target stack (default: dry-run)
  --source-project <name>      Source Compose project (required)
  --target-project <name>      Target Compose project (default: secondfire)
  --env-file <path>            Path to the Compose .env file (required)
  -f, --compose-file <path>    Compose file (repeatable; required)
  --service <name>             Service to start (repeatable; defaults to core stack)
  --front-door-dir <path>      Optional infra/secondfire-app directory to recreate on target edge
  --front-door-file <path>     Optional extra Compose file for front door (repeatable)
  --helper-image <image>       Local helper image for verification (default: debian:trixie-slim)
  -h, --help                   Show this help
`);
}

function main() {
  const opts = parseCutoverArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return;
  }
  if (!opts.envFile) throw new Error("Pass --env-file <path>.");
  if (opts.composeFiles.length === 0) throw new Error("Pass at least one -f <compose-file>.");

  assertProjectStopped(opts.sourceProject);
  const services = opts.services.length > 0 ? opts.services : DEFAULT_SERVICES;

  // Validate Compose config without printing secrets.
  runCompose({
    project: opts.targetProject,
    envFile: opts.envFile,
    composeFiles: opts.composeFiles,
    extra: ["config", "--quiet"],
  });

  // Always verify volumes before switching so an interrupted copy can never go live.
  const sourceVolumes = listProjectVolumes(opts.sourceProject);
  if (sourceVolumes.length === 0) {
    throw new Error(`No volumes found for source project "${opts.sourceProject}".`);
  }
  for (const src of sourceVolumes) {
    const targetFullName = `${opts.targetProject}_${src.shortName}`;
    if (!opts.apply) {
      console.log(`[dry-run] Would verify ${src.fullName} == ${targetFullName} before switching.`);
    } else {
      const { dst } = verifyVolumeMatch({
        sourceVolume: src.fullName,
        targetVolume: targetFullName,
        helperImage: opts.helperImage,
      });
      console.log(
        `Pre-switch check passed for ${targetFullName} (files=${dst.fileCount}, bytes=${dst.totalBytes}).`,
      );
    }
  }

  if (!opts.apply) {
    console.log(
      `[dry-run] Would start project "${opts.targetProject}" services: ${services.join(" ")}`,
    );
    if (opts.frontDoorDir) {
      console.log(
        `[dry-run] Would recreate front door in ${opts.frontDoorDir} on network ${opts.targetProject}_edge`,
      );
    }
    return;
  }

  runCompose({
    project: opts.targetProject,
    envFile: opts.envFile,
    composeFiles: opts.composeFiles,
    extra: ["up", "-d", "--no-build", "--pull", "never", "--wait", ...services],
  });
  console.log(`Started target project "${opts.targetProject}".`);

  if (opts.frontDoorDir) {
    const fdArgs = ["compose"];
    for (const file of opts.frontDoorComposeFiles) fdArgs.push("-f", file);
    fdArgs.push("up", "-d", "--force-recreate");
    runDocker(fdArgs, { cwd: opts.frontDoorDir });
    console.log(`Recreated front door in ${opts.frontDoorDir}.`);
  }

  console.log(
    `Switch to "${opts.targetProject}" completed. Old "${opts.sourceProject}" volumes were left intact.`,
  );
}

main();
