// What an image of the app says about itself: its migrations and its commit.
import { docker, lines, runDocker } from "./cutover-lib.mjs";

/** The migrations inside an image of the app, each with the SHA-256 of its file. */
export function migrationsOfImage(image) {
  const { status, stdout } = docker([
    ...["run", "--rm", "--pull", "never", "--network", "none", "--entrypoint", "sh", image],
    ...["-c", "cd /app/packages/db/prisma/migrations && sha256sum */migration.sql"],
  ]);
  const found = lines(stdout ?? "").map((line) => {
    const [, hash, name] = /^([0-9a-f]{64}) [ *](.+)\/migration\.sql$/.exec(line) ?? [];
    return [name, hash];
  });
  if (status !== 0 || !found.length || found.some(([name]) => !name))
    throw new Error(`The migrations inside the image ${image} cannot be read.`);
  return new Map(found);
}

/** The commit an image was built from. Whoever builds it may write a short one, or none. */
export function commitOfImage(image) {
  const settings = JSON.parse(
    runDocker(["image", "inspect", "-f", "{{json .Config.Env}}", image]) || "[]",
  );
  const commit = settings?.find((line) => line.startsWith("GIT_SHA="))?.slice("GIT_SHA=".length);
  return /^[0-9a-f]{7,40}$/.test(commit ?? "") ? commit : undefined;
}
