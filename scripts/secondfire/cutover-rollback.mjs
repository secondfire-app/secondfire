#!/usr/bin/env node
// Rolls back from the target Compose project to the source Compose project.
// Supports two modes:
//   --mode before-reopen : stops target (no -v) and restarts source on its untouched volumes
//   --mode after-reopen  : stops target (no -v), copies target volumes back to source with
//                          verification so writes after reopen are preserved, then starts source
// Dry-run by default; pass --apply to execute. Never deletes volumes.
import {
  assertProjectStopped,
  copyVolumeWithVerification,
  DEFAULT_SERVICES,
  listProjectVolumes,
  parseCutoverArgs,
  runCompose,
  runDocker,
} from "./cutover-lib.mjs";

function usage() {
  console.log(`Usage: node scripts/secondfire/cutover-rollback.mjs --mode <before-reopen|after-reopen> [options]

Rolls back from the target Compose project to the source Compose project.
Dry-run by default; pass --apply to execute. Never deletes any Docker volume.

Options:
  --mode <mode>                Required: "before-reopen" or "after-reopen"
  --apply                      Actually perform the rollback (default: dry-run)
  --source-project <name>      Original Compose project to restore (required)
  --target-project <name>      New Compose project to stop (default: secondfire)
  --env-file <path>            Path to the Compose .env file (required)
  -f, --compose-file <path>    Compose file (repeatable; required)
  --service <name>             Service to start on source (repeatable; defaults to core stack)
  --front-door-dir <path>      Optional infra/secondfire-app directory to restore
  --front-door-file <path>     Optional Compose file(s) for front door restoration (repeatable)
  --helper-image <image>       Local helper image for tar/sha256sum (default: debian:trixie-slim)
  -h, --help                   Show this help
`);
}

function main() {
  const opts = parseCutoverArgs(process.argv.slice(2), { mode: "" });
  if (opts.help) {
    usage();
    return;
  }
  if (opts.mode !== "before-reopen" && opts.mode !== "after-reopen") {
    throw new Error('Pass --mode before-reopen or --mode after-reopen.');
  }
  if (!opts.envFile) throw new Error("Pass --env-file <path>.");
  if (opts.composeFiles.length === 0) throw new Error("Pass at least one -f <compose-file>.");

  const services = opts.services.length > 0 ? opts.services : DEFAULT_SERVICES;

  // Validate Compose config for source project without printing secrets.
  runCompose({
    project: opts.sourceProject,
    envFile: opts.envFile,
    composeFiles: opts.composeFiles,
    extra: ["config", "--quiet"],
  });

  if (!opts.apply) {
    console.log(
      `[dry-run] Would stop target project "${opts.targetProject}" with docker compose down (WITHOUT --volumes).`,
    );
    if (opts.mode === "after-reopen") {
      const targetVolumes = listProjectVolumes(opts.targetProject);
      for (const vol of targetVolumes) {
        copyVolumeWithVerification({
          sourceVolume: vol.fullName,
          targetVolume: `${opts.sourceProject}_${vol.shortName}`,
          helperImage: opts.helperImage,
          apply: false,
        });
      }
    } else {
      console.log(
        `[dry-run] before-reopen: would keep original "${opts.sourceProject}" volumes untouched.`,
      );
    }
    console.log(
      `[dry-run] Would start source project "${opts.sourceProject}" services: ${services.join(" ")}`,
    );
    if (opts.frontDoorDir) {
      console.log(`[dry-run] Would recreate front door in ${opts.frontDoorDir}.`);
    }
    return;
  }

  // Stop target project WITHOUT -v / --volumes.
  runCompose({
    project: opts.targetProject,
    envFile: opts.envFile,
    composeFiles: opts.composeFiles,
    extra: ["down"],
  });
  assertProjectStopped(opts.targetProject);
  assertProjectStopped(opts.sourceProject);

  if (opts.mode === "after-reopen") {
    const targetVolumes = listProjectVolumes(opts.targetProject);
    if (targetVolumes.length === 0) {
      throw new Error(`No volumes found for target project "${opts.targetProject}".`);
    }
    for (const vol of targetVolumes) {
      const destVolume = `${opts.sourceProject}_${vol.shortName}`;
      const result = copyVolumeWithVerification({
        sourceVolume: vol.fullName,
        targetVolume: destVolume,
        helperImage: opts.helperImage,
        apply: true,
      });
      console.log(
        `Copied back ${vol.fullName} -> ${destVolume}: files=${result.dst.fileCount}, bytes=${result.dst.totalBytes}, sha256=${result.dst.digest.slice(0, 12)}...`,
      );
    }
  }

  runCompose({
    project: opts.sourceProject,
    envFile: opts.envFile,
    composeFiles: opts.composeFiles,
    extra: ["up", "-d", "--no-build", "--pull", "never", "--wait", ...services],
  });
  console.log(`Restarted source project "${opts.sourceProject}" (${opts.mode}).`);

  if (opts.frontDoorDir) {
    const fdArgs = ["compose"];
    for (const file of opts.frontDoorComposeFiles) fdArgs.push("-f", file);
    fdArgs.push("up", "-d", "--force-recreate");
    runDocker(fdArgs, { cwd: opts.frontDoorDir });
    console.log(`Restored front door in ${opts.frontDoorDir}.`);
  }

  console.log(
    `Rollback (${opts.mode}) completed. Volumes of both "${opts.sourceProject}" and "${opts.targetProject}" were preserved.`,
  );
}

main();
