// Shared helpers for the Secondfire Tappa 6 installation cutover scripts.
// Dry-run by default, fail-fast, never prints env values, never deletes volumes.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export const IN_PROGRESS_MARKER = ".secondfire-copy-in-progress";
export const DEFAULT_TARGET_PROJECT = "secondfire";
export const DEFAULT_HELPER_IMAGE = "debian:trixie-slim";
export const DEFAULT_SERVICES = ["postgres", "migrate", "api", "worker", "web", "caddy"];

const PROJECT_NAME_RE = /^[a-z0-9][a-z0-9_-]*$/;
const VOLUME_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;

export function assertProjectName(name, label) {
  if (!name || !PROJECT_NAME_RE.test(name)) {
    throw new Error(`Invalid ${label} project name: ${name}`);
  }
  return name;
}

export function assertVolumeName(name) {
  if (!name || !VOLUME_NAME_RE.test(name)) {
    throw new Error(`Invalid volume name: ${name}`);
  }
  return name;
}

export function parseCutoverArgs(argv, extraFlags = {}) {
  const opts = {
    apply: false,
    sourceProject: "",
    targetProject: DEFAULT_TARGET_PROJECT,
    envFile: "",
    composeFiles: [],
    services: [],
    frontDoorDir: "",
    frontDoorComposeFiles: [],
    helperImage: DEFAULT_HELPER_IMAGE,
    help: false,
    ...extraFlags,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      i += 1;
      return argv[i];
    };
    switch (arg) {
      case "--apply":
        opts.apply = true;
        break;
      case "--dry-run":
        opts.apply = false;
        break;
      case "--help":
      case "-h":
        opts.help = true;
        break;
      case "--source-project":
        opts.sourceProject = assertProjectName(next(), "source");
        break;
      case "--target-project":
        opts.targetProject = assertProjectName(next(), "target");
        break;
      case "--env-file":
        opts.envFile = next();
        break;
      case "-f":
      case "--compose-file":
        opts.composeFiles.push(next());
        break;
      case "--service":
        opts.services.push(next());
        break;
      case "--front-door-dir":
        opts.frontDoorDir = next();
        break;
      case "--front-door-file":
        opts.frontDoorComposeFiles.push(next());
        break;
      case "--helper-image":
        opts.helperImage = next();
        break;
      case "--mode":
        if (!("mode" in extraFlags)) throw new Error(`Unknown option: ${arg}`);
        opts.mode = next();
        break;
      case "--min-free-gb":
        if (!("minFreeGb" in extraFlags)) throw new Error(`Unknown option: ${arg}`);
        opts.minFreeGb = Number(next());
        break;
      case "--legacy-env-prefix":
        if (!("legacyEnvPrefix" in extraFlags)) throw new Error(`Unknown option: ${arg}`);
        opts.legacyEnvPrefix = next();
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!opts.help) {
    assertProjectName(opts.sourceProject, "source");
    assertProjectName(opts.targetProject, "target");
    if (opts.sourceProject === opts.targetProject) {
      throw new Error("Source and target Compose project names must differ.");
    }
  }
  return opts;
}

export function runDocker(args, options = {}) {
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 32 << 20,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    throw new Error(`docker ${args.slice(0, 3).join(" ")} failed (exit ${result.status}): ${detail}`);
  }
  return result.stdout.trim();
}

export function buildComposeArgs({ project, envFile, composeFiles, extra = [] }) {
  const args = ["compose", "--project-name", assertProjectName(project, "compose")];
  if (envFile) args.push("--env-file", envFile);
  for (const file of composeFiles) args.push("-f", file);
  args.push(...extra);
  return args;
}

export function runCompose({ project, envFile, composeFiles, extra = [], cwd }) {
  return runDocker(buildComposeArgs({ project, envFile, composeFiles, extra }), { cwd });
}

/**
 * Inspects a `.env` file by key names only. Never returns or prints values.
 */
export function auditEnvFileKeys(envFile, legacyPrefix = "") {
  if (!envFile || !existsSync(envFile)) {
    throw new Error(`Environment file not found: ${envFile || "(not provided)"}`);
  }
  const contents = readFileSync(envFile, "utf8");
  const keys = new Map();
  for (const raw of contents.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line
      .slice(0, eq)
      .trim()
      .replace(/^export\s+/, "");
    const value = line.slice(eq + 1).trim();
    keys.set(key, value.length > 0 && value !== '""' && value !== "''");
  }
  const legacyKeys = legacyPrefix
    ? [...keys.keys()]
        .filter((k) => k.startsWith(legacyPrefix) || k.startsWith(`EXPO_PUBLIC_${legacyPrefix}`))
        .sort()
    : [];
  const secondfireKeys = [...keys.keys()]
    .filter((k) => /^(?:EXPO_PUBLIC_)?SECONDFIRE_/.test(k))
    .sort();
  return { keys, legacyKeys, secondfireKeys };
}

export function listProjectContainers(project, { runningOnly = false } = {}) {
  const args = [
    "ps",
    ...(runningOnly ? [] : ["-a"]),
    "--filter",
    `label=com.docker.compose.project=${assertProjectName(project, "compose")}`,
    "--format",
    "{{.ID}}\t{{.Names}}\t{{.State}}\t{{.Label \"com.docker.compose.service\"}}",
  ];
  const out = runDocker(args);
  if (!out) return [];
  return out.split("\n").map((line) => {
    const [id, name, state, service] = line.split("\t");
    return { id, name, state, service };
  });
}

export function assertProjectStopped(project) {
  const running = listProjectContainers(project, { runningOnly: true });
  if (running.length > 0) {
    const names = running.map((c) => `${c.name} (${c.service})`).join(", ");
    throw new Error(`Project "${project}" still has running containers: ${names}`);
  }
}

export function listProjectVolumes(project) {
  const prefix = `${assertProjectName(project, "compose")}_`;
  const byLabel = runDocker([
    "volume",
    "ls",
    "--filter",
    `label=com.docker.compose.project=${project}`,
    "--format",
    "{{.Name}}",
  ]);
  const all = runDocker(["volume", "ls", "--format", "{{.Name}}"]);
  const names = new Set();
  for (const name of byLabel.split("\n").filter(Boolean)) names.add(name);
  for (const name of all.split("\n").filter(Boolean)) {
    if (name.startsWith(prefix)) names.add(name);
  }
  return [...names].sort().map((fullName) => ({
    fullName,
    shortName: fullName.startsWith(prefix) ? fullName.slice(prefix.length) : fullName,
  }));
}

export function inspectVolumeLabels(volumeName) {
  const raw = runDocker([
    "volume",
    "inspect",
    "--format",
    "{{json .Labels}}",
    assertVolumeName(volumeName),
  ]);
  return JSON.parse(raw || "null") ?? {};
}

export function volumeExists(volumeName) {
  const result = spawnSync("docker", ["volume", "inspect", assertVolumeName(volumeName)], {
    encoding: "utf8",
  });
  return result.status === 0;
}

const MANIFEST_SHELL = `
set -eu
root="$1"
cd "$root"
if [ -e "${IN_PROGRESS_MARKER}" ]; then
  echo "MARKER_PRESENT"
  exit 0
fi
dirs=$(find . -mindepth 1 -type d | LC_ALL=C sort)
links=$(find . -mindepth 1 -type l | LC_ALL=C sort | while IFS= read -r p; do printf 'L %s -> %s\\n' "$p" "$(readlink "$p")"; done)
files=$(find . -mindepth 1 -type f | LC_ALL=C sort)
file_count=$(printf '%s\\n' "$files" | sed '/^$/d' | wc -l | tr -d ' ')
dir_count=$(printf '%s\\n' "$dirs" | sed '/^$/d' | wc -l | tr -d ' ')
total_bytes=$(find . -mindepth 1 -type f -exec stat -c '%s' {} + 2>/dev/null | awk '{s+=$1} END {print s+0}')
digest=$(
  {
    printf 'DIRS\\n%s\\n' "$dirs"
    printf 'LINKS\\n%s\\n' "$links"
    printf 'FILES\\n'
    if [ -n "$files" ]; then
      printf '%s\\n' "$files" | while IFS= read -r p; do
        printf '%s ' "$(stat -c '%a' "$p")"
        sha256sum "$p"
      done
    fi
  } | sha256sum | awk '{print $1}'
)
printf 'OK %s %s %s %s\\n' "$file_count" "$dir_count" "$total_bytes" "$digest"
`;

export function computeVolumeManifest(volumeName, helperImage = DEFAULT_HELPER_IMAGE) {
  const out = runDocker([
    "run",
    "--rm",
    "--pull",
    "never",
    "--network",
    "none",
    "-v",
    `${assertVolumeName(volumeName)}:/vol:ro`,
    helperImage,
    "sh",
    "-c",
    MANIFEST_SHELL,
    "--",
    "/vol",
  ]);
  if (out === "MARKER_PRESENT") {
    return { inProgress: true, fileCount: 0, dirCount: 0, totalBytes: 0, digest: null };
  }
  const match = out.match(/^OK (\d+) (\d+) (\d+) ([0-9a-f]{64})$/);
  if (!match) {
    throw new Error(`Unexpected manifest output for volume ${volumeName}: ${out}`);
  }
  return {
    inProgress: false,
    fileCount: Number(match[1]),
    dirCount: Number(match[2]),
    totalBytes: Number(match[3]),
    digest: match[4],
  };
}

export function verifyVolumeMatch({
  sourceVolume,
  targetVolume,
  helperImage = DEFAULT_HELPER_IMAGE,
}) {
  const src = computeVolumeManifest(sourceVolume, helperImage);
  if (src.inProgress) {
    throw new Error(`Source volume ${sourceVolume} has an unfinished copy marker.`);
  }
  const dst = computeVolumeManifest(targetVolume, helperImage);
  if (dst.inProgress) {
    throw new Error(
      `Target volume ${targetVolume} has an unfinished copy marker (${IN_PROGRESS_MARKER}). Re-run cutover-copy-volumes.mjs --apply before switching.`,
    );
  }
  if (
    src.fileCount !== dst.fileCount ||
    src.dirCount !== dst.dirCount ||
    src.totalBytes !== dst.totalBytes ||
    src.digest !== dst.digest
  ) {
    throw new Error(
      `Volume verification mismatch for ${sourceVolume} -> ${targetVolume}: ` +
        `source(files=${src.fileCount}, dirs=${src.dirCount}, bytes=${src.totalBytes}, sha256=${src.digest}) != ` +
        `target(files=${dst.fileCount}, dirs=${dst.dirCount}, bytes=${dst.totalBytes}, sha256=${dst.digest})`,
    );
  }
  return { src, dst };
}

const COPY_SHELL = `
set -eu
marker="/dst/${IN_PROGRESS_MARKER}"
touch "$marker"
find /dst -mindepth 1 -maxdepth 1 ! -name "${IN_PROGRESS_MARKER}" -exec rm -rf -- {} +
tar -C /src --numeric-owner -cpf - . | tar -C /dst --numeric-owner -xpf -
`;

const CLEAR_MARKER_SHELL = `
set -eu
rm -f "/dst/${IN_PROGRESS_MARKER}"
`;

export function copyVolumeWithVerification({
  sourceVolume,
  targetVolume,
  helperImage = DEFAULT_HELPER_IMAGE,
  apply = false,
}) {
  assertVolumeName(sourceVolume);
  assertVolumeName(targetVolume);
  if (sourceVolume === targetVolume) {
    throw new Error(`Refusing to copy volume onto itself: ${sourceVolume}`);
  }
  if (!volumeExists(sourceVolume)) {
    throw new Error(`Source volume does not exist: ${sourceVolume}`);
  }
  if (!apply) {
    console.log(
      `[dry-run] Would copy ${sourceVolume} -> ${targetVolume} (source mounted read-only) and verify file count, byte size, and SHA-256 manifest.`,
    );
    return null;
  }
  if (!volumeExists(targetVolume)) {
    throw new Error(
      `Target volume ${targetVolume} does not exist. Create it via docker compose create first so it receives Compose labels.`,
    );
  }

  // Copy with source strictly read-only and marker set on target until verified.
  runDocker([
    "run",
    "--rm",
    "--pull",
    "never",
    "--network",
    "none",
    "-v",
    `${sourceVolume}:/src:ro`,
    "-v",
    `${targetVolume}:/dst:rw`,
    helperImage,
    "sh",
    "-c",
    COPY_SHELL,
  ]);

  // Verify while marker is excluded from target comparison, then clear marker only on exact match.
  const verifyShell = `
set -eu
rm -f "/dst/${IN_PROGRESS_MARKER}"
`;
  // Compare source against target ignoring the marker first, so if verification fails the marker stays!
  const src = computeVolumeManifest(sourceVolume, helperImage);
  const dstWithMarkerIgnored = runDocker([
    "run",
    "--rm",
    "--pull",
    "never",
    "--network",
    "none",
    "-v",
    `${targetVolume}:/vol:ro`,
    helperImage,
    "sh",
    "-c",
    `
set -eu
cd /vol
dirs=$(find . -mindepth 1 -type d | LC_ALL=C sort)
links=$(find . -mindepth 1 -type l | LC_ALL=C sort | while IFS= read -r p; do printf 'L %s -> %s\\n' "$p" "$(readlink "$p")"; done)
files=$(find . -mindepth 1 -type f ! -path "./${IN_PROGRESS_MARKER}" | LC_ALL=C sort)
file_count=$(printf '%s\\n' "$files" | sed '/^$/d' | wc -l | tr -d ' ')
dir_count=$(printf '%s\\n' "$dirs" | sed '/^$/d' | wc -l | tr -d ' ')
total_bytes=$(find . -mindepth 1 -type f ! -path "./${IN_PROGRESS_MARKER}" -exec stat -c '%s' {} + 2>/dev/null | awk '{s+=$1} END {print s+0}')
digest=$(
  {
    printf 'DIRS\\n%s\\n' "$dirs"
    printf 'LINKS\\n%s\\n' "$links"
    printf 'FILES\\n'
    if [ -n "$files" ]; then
      printf '%s\\n' "$files" | while IFS= read -r p; do
        printf '%s ' "$(stat -c '%a' "$p")"
        sha256sum "$p"
      done
    fi
  } | sha256sum | awk '{print $1}'
)
printf 'OK %s %s %s %s\\n' "$file_count" "$dir_count" "$total_bytes" "$digest"
`,
  ]);
  const match = dstWithMarkerIgnored.match(/^OK (\d+) (\d+) (\d+) ([0-9a-f]{64})$/);
  if (!match) {
    throw new Error(`Unexpected verification output for ${targetVolume}: ${dstWithMarkerIgnored}`);
  }
  const dst = {
    fileCount: Number(match[1]),
    dirCount: Number(match[2]),
    totalBytes: Number(match[3]),
    digest: match[4],
  };
  if (
    src.fileCount !== dst.fileCount ||
    src.dirCount !== dst.dirCount ||
    src.totalBytes !== dst.totalBytes ||
    src.digest !== dst.digest
  ) {
    throw new Error(
      `Copy verification failed for ${sourceVolume} -> ${targetVolume} (marker kept on target).`,
    );
  }

  runDocker([
    "run",
    "--rm",
    "--pull",
    "never",
    "--network",
    "none",
    "-v",
    `${targetVolume}:/dst:rw`,
    helperImage,
    "sh",
    "-c",
    CLEAR_MARKER_SHELL || verifyShell,
  ]);
  return { src, dst };
}

export function freeDiskBytes(targetPath = "/") {
  const out = execFileSync("df", ["-k", targetPath], { encoding: "utf8" }).trim().split("\n");
  const parts = out[out.length - 1]?.trim().split(/\s+/) ?? [];
  const availKb = Number(parts[3]);
  if (!Number.isFinite(availKb)) {
    throw new Error(`Unable to parse free disk space from df -k ${targetPath}`);
  }
  return availKb * 1024;
}
