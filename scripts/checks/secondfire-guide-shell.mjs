// What the tests of install-and-rollback.md share: its shell, and an invented install to run it on.
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const guide = readFileSync(`${root}docs/secondfire/install-and-rollback.md`, "utf8");
export const shell = /^```bash shell\n([\s\S]*?)^```$/m.exec(guide)[1];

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
 * migration that the original has too, like a real one. `running` is the image of its containers.
 */
export function inventedInstall(dir, { running = IMAGE, commit = "" } = {}) {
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
    containers: running ? "1\tproject-api-1\tproject\tapi\t\n" : "",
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
  ps*) cat containers ;;
  "inspect -f {{.Image}} 1") echo ${running} ;;
  "image inspect -f {{json .Config.Env}} ${IMAGE}") cat image-settings ;;
  "image inspect -f {{.Id}} invented/app:previous") echo ${IMAGE} ;;
  "run --rm --pull never --network none --entrypoint sh ${IMAGE} "*) cat image-migrations ;;
  *"config --format json") cat stack ;;
  *) echo invented ;;
esac
`,
  );
  chmodSync(path.join(bin, "docker"), 0o755);
  return { bin, old: writeCheckout(path.join(dir, "old")), env: path.join(dir, "old.env") };
}
