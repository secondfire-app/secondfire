#!/usr/bin/env node
// Creates target Compose volumes with proper Compose labels and copies data from the source
// project's volumes with full file-count, byte-size, and SHA-256 verification.
// Dry-run by default; pass --apply to execute. Never deletes source volumes.
import {
  assertProjectStopped,
  copyVolumeWithVerification,
  inspectVolumeLabels,
  listProjectVolumes,
  parseCutoverArgs,
  runCompose,
} from "./cutover-lib.mjs";

function usage() {
  console.log(`Usage: node scripts/secondfire/cutover-copy-volumes.mjs [options]

Copies all Docker volumes from the source Compose project to the target Compose project
with file-count, byte-size, and SHA-256 verification.
Dry-run by default; pass --apply to execute. Never deletes source volumes.

Options:
  --apply                   Actually create target volumes and copy data (default: dry-run)
  --source-project <name>   Source Compose project (required)
  --target-project <name>   Target Compose project (default: secondfire)
  --env-file <path>         Path to the Compose .env file (required)
  -f, --compose-file <path> Compose file (repeatable; required)
  --helper-image <image>    Local helper image for tar/sha256sum (default: debian:trixie-slim)
  -h, --help                Show this help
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

  // Refuse to copy while either stack has running containers.
  assertProjectStopped(opts.sourceProject);
  assertProjectStopped(opts.targetProject);

  const sourceVolumes = listProjectVolumes(opts.sourceProject);
  if (sourceVolumes.length === 0) {
    throw new Error(`No volumes found for source project "${opts.sourceProject}".`);
  }

  // Validate Compose config first without printing secrets.
  runCompose({
    project: opts.targetProject,
    envFile: opts.envFile,
    composeFiles: opts.composeFiles,
    extra: ["config", "--quiet"],
  });

  if (!opts.apply) {
    console.log(
      `[dry-run] Would run: docker compose --project-name ${opts.targetProject} ... create --no-build --pull never`,
    );
  } else {
    // Create target stack resources first so Docker Compose assigns com.docker.compose.* labels.
    runCompose({
      project: opts.targetProject,
      envFile: opts.envFile,
      composeFiles: opts.composeFiles,
      extra: ["create", "--no-build", "--pull", "never"],
    });
  }

  for (const src of sourceVolumes) {
    const targetFullName = `${opts.targetProject}_${src.shortName}`;
    if (opts.apply) {
      const labels = inspectVolumeLabels(targetFullName);
      if (
        labels["com.docker.compose.project"] !== opts.targetProject ||
        labels["com.docker.compose.volume"] !== src.shortName
      ) {
        throw new Error(
          `Target volume ${targetFullName} is missing expected Compose labels (project=${labels["com.docker.compose.project"]}, volume=${labels["com.docker.compose.volume"]}).`,
        );
      }
    }
    const result = copyVolumeWithVerification({
      sourceVolume: src.fullName,
      targetVolume: targetFullName,
      helperImage: opts.helperImage,
      apply: opts.apply,
    });
    if (result) {
      console.log(
        `Verified ${src.fullName} -> ${targetFullName}: files=${result.dst.fileCount}, dirs=${result.dst.dirCount}, bytes=${result.dst.totalBytes}, sha256=${result.dst.digest.slice(0, 12)}...`,
      );
    }
  }

  console.log(
    opts.apply
      ? `All ${sourceVolumes.length} volume(s) copied and verified. Source volumes were left intact.`
      : `[dry-run] Planned copy of ${sourceVolumes.length} volume(s). Pass --apply to execute.`,
  );
}

main();
