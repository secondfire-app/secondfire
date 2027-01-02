import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import type { Followed } from "@secondfire/adapters";
import { readEngineState, rollbackEngine, updateEngine } from "@secondfire/adapters";
import { loadRootEnv } from "@secondfire/core/node/load-root-env";
import { createDb, whileNoPilotJob } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";

loadRootEnv();

const USAGE = `Usage: secondfire-freefall-update <nightly|status|rollback>
  nightly   Bring new Pilot sessions to the followed Freefall release, once it passed its trial
  status    What new sessions start
  rollback  Back to the release before, until the followed record changes

SECONDFIRE_FREEFALL_ENGINES  Folder for the releases. The worker reads it, only this command writes it.
SECONDFIRE_FREEFALL_FOLLOWED File with "vX.Y.Z <revision> <SHA-256 of the source>".`;

const WORKER = "/opt/secondfire-freefall";
const DONE = new Set(["current", "image_newer", "held", "activated", "rolled_back"]);

const command = process.argv[2];
const root = process.env.SECONDFIRE_FREEFALL_ENGINES;
const followed = process.env.SECONDFIRE_FREEFALL_FOLLOWED;
if (!root || !["nightly", "status", "rollback"].includes(command ?? "")) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}
if (command === "status") {
  process.stdout.write(`${JSON.stringify(readEngineState(root))}\n`);
  process.exit(0);
}
if (!followed || !process.env.DATABASE_URL) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}

const prepare = async ({ version, revision, digest }: Followed) => {
  const { stdout } = await promisify(execFile)(
    `${WORKER}/python/bin/python3.13`,
    [
      "-I",
      "-B",
      "-S",
      `${WORKER}/trial/release.py`,
      WORKER,
      `${root}/releases`,
      version,
      revision,
      digest,
    ],
    { env: { PATH: "/usr/bin:/bin" }, timeout: 900_000, maxBuffer: 4 * 1024 * 1024 },
  );
  return stdout.trim();
};

const { prisma, pool } = createDb(process.env.DATABASE_URL);
try {
  const update = {
    root,
    worker: WORKER,
    record: await readFile(followed, "utf8"),
    prepare,
    whileIdle: (change: () => void) => whileNoPilotJob(prisma, change),
  };
  const outcome =
    command === "rollback" ? await rollbackEngine(update) : await updateEngine(update);
  process.stdout.write(`${outcome}\n`);
  process.exitCode = DONE.has(outcome) ? 0 : 1;
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : "The Freefall update failed."}\n`,
  );
  process.exitCode = 1;
} finally {
  await bestEffort("disconnect database client", prisma.$disconnect());
  await bestEffort("close database pool", pool.end());
}
