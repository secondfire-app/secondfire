// What the tests of install-and-rollback.md share: its shell, and an invented install to run it on.
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const guide = readFileSync(`${root}docs/secondfire/install-and-rollback.md`, "utf8");
/** The commands of a named block of the guide. */
export function block(name) {
  const [, indent, text] = new RegExp(`^( *)\`\`\`bash ${name}\\n([\\s\\S]*?)^ *\`\`\`$`, "m").exec(
    guide,
  );
  return text.replaceAll(new RegExp(`^${indent}`, "gm"), "");
}
export const shell = block("shell");

export const IMAGE = "sha256:previous";
const APPLIED = {
  "packages/db/prisma/migrations": ["0001_first", "20260103000000_shared"],
  "packages/own/migrations": ["20260102000000_two", "20260103000000_shared"],
};
const sql = (folder, name) => `SELECT '${name} of ${folder}';\n`;

/** Writes the migrations of the version in use. `folders` leaves some of them out. */
export function writeCheckout(checkout, folders = Object.keys(APPLIED)) {
  for (const folder of folders)
    for (const name of APPLIED[folder]) {
      mkdirSync(path.join(checkout, folder, name), { recursive: true });
      writeFileSync(path.join(checkout, folder, name, "migration.sql"), sql(folder, name));
    }
  return checkout;
}

/**
 * A Docker that holds the version in use, with its checkout in "old". The image has our copy of a
 * migration that the original has too, like a real one. `running` is the image of its api, and
 * `target` the one of the api of "secondfire". `targetCommit` is the commit of that image. Docker
 * writes down in "started" what it starts or stops, and node every script but the one that finds the version.
 */
export function inventedInstall(
  dir,
  { running = IMAGE, commit = "", target = "", targetCommit = "" } = {},
) {
  const names = new Map(
    Object.entries(APPLIED).flatMap(([folder, names]) =>
      names.map((name) => [name, createHash("sha256").update(sql(folder, name)).digest("hex")]),
    ),
  );
  const files = {
    "image-migrations": [...names]
      .map(([name, hash]) => `${hash}  ${name}/migration.sql\n`)
      .join(""),
    "image-settings": JSON.stringify(["NODE_ENV=production", `GIT_SHA=${commit}`]),
    // Node itself reads the file after --env-file, so it must be there.
    "old.env": "",
    "target-settings": JSON.stringify([`GIT_SHA=${targetCommit}`]),
    containers: running ? "1\tproject-api-1\tproject\tapi\t\n" : "",
    "target-containers": target ? "2\tsecondfire-api-1\tsecondfire\tapi\t\n" : "",
    started: "",
    stack: JSON.stringify({ services: { migrate: { image: "invented/app:previous" } } }),
  };
  const bin = path.join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  writeFileSync(
    path.join(bin, "docker"),
    `#!/bin/sh
cd '${dir}'
case "$*" in
  "context show") echo chosen ;;
  info*) echo invented ;;
  *" up "* | *" down") echo "$RAKAZO_DEPLOYED_MIGRATIONS docker $*" >> started ;;
  "ps "*"project=secondfire "*) cat target-containers ;;
  ps*) cat containers ;;
  "inspect -f {{.Image}} 1") echo ${running} ;;
  "inspect -f {{.Image}} 2") echo ${target} ;;
  "image inspect -f {{json .Config.Env}} ${IMAGE}") cat image-settings ;;
  "image inspect -f {{json .Config.Env}} ${target}") cat target-settings ;;
  "image inspect -f {{.Id}} invented/app:previous") echo ${IMAGE} ;;
  "run --rm --pull never --network none --entrypoint sh ${IMAGE} "*) cat image-migrations ;;
  *"config --format json") cat stack ;;
  *) echo invented ;;
esac
`,
  );
  writeFileSync(
    path.join(bin, "node"),
    `#!/bin/sh
case "$1" in
  *cutover-previous-version.mjs) exec '${process.execPath}' "$@" ;;
  *) echo "$RAKAZO_DEPLOYED_MIGRATIONS node $1" >> '${dir}/started' ;;
esac
`,
  );
  for (const name of ["docker", "node"]) chmodSync(path.join(bin, name), 0o755);
  return { bin, old: writeCheckout(path.join(dir, "old")), env: path.join(dir, "old.env") };
}
