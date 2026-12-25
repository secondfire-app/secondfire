#!/usr/bin/env node
// Proves that a checkout is the version in use before the move, and prints what it applied.
//
// migrate holds back a migration that removes something the previous version still reads, for as
// long as that version does not have it. A list from another checkout would let it go too early.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { gitEnvironment } from "../git-environment.mjs";
import {
  containers,
  docker,
  imageExists,
  lines,
  listed,
  loadStack,
  PROJECT_LABEL,
  runDocker,
  runScript,
} from "./cutover-lib.mjs";

/** The migrations of a checkout as its image holds them: ours are copied over the upstream ones. */
function migrationsOfCheckout(checkout) {
  const packages = path.join(checkout, "packages");
  const found = new Map();
  const folders = existsSync(packages) ? readdirSync(packages).sort() : [];
  for (const folder of ["db/prisma/migrations", ...folders.map((name) => `${name}/migrations`)]) {
    const migrations = path.join(packages, folder);
    if (!existsSync(migrations)) continue;
    for (const name of readdirSync(migrations)) {
      const file = path.join(migrations, name, "migration.sql");
      if (existsSync(file))
        found.set(name, createHash("sha256").update(readFileSync(file)).digest("hex"));
    }
  }
  return found;
}

function migrationsOfImage(image) {
  const { status, stdout } = docker([
    ...["run", "--rm", "--pull", "never", "--network", "none", "--entrypoint", "sh", image],
    ...["-c", "cd /app/packages/db/prisma/migrations && sha256sum */migration.sql"],
  ]);
  const found = lines(stdout ?? "").map((line) => {
    const [, hash, name] = /^([0-9a-f]{64}) [ *](.+)\/migration\.sql$/.exec(line) ?? [];
    return [name, hash];
  });
  if (status !== 0 || !found.length || found.some(([name]) => !name))
    throw new Error("The migrations inside the image of the previous version cannot be read.");
  return new Map(found);
}

function commitOf(checkout) {
  if (!existsSync(path.join(checkout, ".git"))) return undefined;
  const { status, stdout } = spawnSync("git", ["-C", checkout, "rev-parse", "HEAD"], {
    encoding: "utf8",
    env: gitEnvironment(),
  });
  return status === 0 ? stdout.trim() : undefined;
}

/** The commit an image was built from. Whoever builds it may write a short one, or none. */
function commitOfImage(image) {
  const settings = JSON.parse(
    runDocker(["image", "inspect", "-f", "{{json .Config.Env}}", image]) || "[]",
  );
  const commit = settings?.find((line) => line.startsWith("GIT_SHA="))?.slice("GIT_SHA=".length);
  return /^[0-9a-f]{7,40}$/.test(commit ?? "") ? commit : undefined;
}

const some = (names) =>
  `${names.length} (${listed(names.slice(0, 3))}${names.length > 3 ? ", ..." : ""})`;

runScript({
  about: `Checks that the folder in PREVIOUS_CHECKOUT is a whole copy of the version in use before the
move, and prints the migrations of that version. NEXT_CHECKOUT is the folder of the version to
install, which can be older than this script. Pass the files of the previous version. Changes
nothing.`,
  main(opts) {
    const folder = process.env.PREVIOUS_CHECKOUT;
    if (!folder || !existsSync(folder))
      throw new Error(`OLD must name the checkout in use today. There is no folder "${folder}".`);
    const nextFolder = process.env.NEXT_CHECKOUT;
    if (!nextFolder || !existsSync(nextFolder))
      throw new Error(
        `NEW must name the checkout of the version to install. There is no folder "${nextFolder}".`,
      );
    const old = realpathSync(folder);
    if (old === realpathSync(nextFolder))
      throw new Error("OLD and NEW are the same folder. OLD must be the checkout in use today.");

    const stack = loadStack(opts.composeFiles, opts.envFile, opts.sourceProject);
    const name = stack.services.migrate?.image;
    if (!name || !imageExists(name))
      throw new Error(
        `The image of the previous version, "${name}", is not on this Docker. Check OLD_ENV, and never remove that image before the return window ends.`,
      );
    const image = runDocker(["image", "inspect", "-f", "{{.Id}}", name]);
    const next = commitOf(nextFolder);
    const isNew = (commit) => Boolean(commit && next?.startsWith(commit));
    const built = commitOfImage(image);
    if (isNew(built))
      throw new Error(`OLD_ENV names "${name}", which is the image of the new version in NEW.`);

    // After a return the previous version runs on the new project, which otherwise has the new one.
    const app = [opts.sourceProject, opts.targetProject].flatMap((project) =>
      containers(
        [`label=${PROJECT_LABEL}=${project}`, "label=com.docker.compose.oneoff=False"],
        true,
      ).filter(({ service }) => ["api", "worker"].includes(service)),
    );
    const previous = app.filter(({ id, name: container, project }) => {
      const running = runDocker(["inspect", "-f", "{{.Image}}", id]);
      if (running === image) return true;
      if (project === opts.targetProject && isNew(commitOfImage(running))) return false;
      throw new Error(
        `${container} does not run "${name}", the image that OLD_ENV names. OLD_ENV and OLD must be those of the version in use today.`,
      );
    });

    const inImage = migrationsOfImage(image);
    const inFolder = migrationsOfCheckout(old);
    const missing = [...inImage.keys()].filter((key) => !inFolder.has(key));
    const extra = [...inFolder.keys()].filter((key) => !inImage.has(key));
    const changed = [...inImage.keys()].filter(
      (key) => inFolder.has(key) && inFolder.get(key) !== inImage.get(key),
    );
    const wrong = Object.entries({ missing, "of another version": extra, changed })
      .filter(([, names]) => names.length)
      .map(([what, names]) => `${what}: ${some(names)}`);
    if (wrong.length)
      throw new Error(
        `OLD is not a whole copy of the version in use today, "${name}". Migrations ${wrong.join("; ")}.`,
      );
    const commit = commitOf(old);
    if (built && commit && !commit.startsWith(built))
      throw new Error(
        `OLD is at the commit ${commit}, but the version in use today, "${name}", was built from ${built}.`,
      );

    if (!previous.length)
      console.error(
        `Note: the previous version has no containers any more, so it is the one that OLD_ENV names: "${name}".`,
      );
    if (!built || !commit)
      console.error(
        "Note: the commit of OLD or of its image is not known. Only their migrations were compared.",
      );
    console.log(`DEPLOYED_MIGRATIONS=${[...inImage.keys()].sort().join(",")}`);
  },
});
