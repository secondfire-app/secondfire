#!/usr/bin/env node
// Leaves one note in the queue for Arkbrain, in the install that prepare.mjs made. Run it right
// before the site closes. Needs EXPECT_DOCKER and TRIAL_DIR; takes ARKBRAIN_KEY_FILE and
// ARKBRAIN_TENANT, both or none. See docs/secondfire/trial-install.md.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expectDocker } from "../cutover-lib.mjs";
import { docker } from "../rehearsal/client.mjs";
import { DOOR_PORT, PREVIOUS, STACK_PORT } from "../rehearsal/previous-install.mjs";
import { queueNote } from "./content.mjs";

const { env } = process;

/** This writes in a database, so it must be the one of the trial and no other. */
function openTrial() {
  for (const name of ["EXPECT_DOCKER", "TRIAL_DIR"])
    if (!env[name]) throw new Error(`Set ${name}. Nothing was changed.`);
  expectDocker(env.EXPECT_DOCKER);
  const dir = path.resolve(env.TRIAL_DIR);
  const envFile = docker(
    [
      ...["inspect", `${PREVIOUS.project}-api-1`, "-f"],
      '{{.State.Running}} {{index .Config.Labels "com.docker.compose.project.environment_file"}}',
    ],
    { allowFailure: true },
  );
  if (!existsSync(`${dir}/accounts.json`) || envFile !== `true ${dir}/old.env`)
    throw new Error(
      `The site that is on was not made by prepare.mjs in ${dir}. Nothing was changed.`,
    );
  if (!existsSync(`${dir}/guide-values.sh`))
    throw new Error(
      `The preparation in ${dir} did not finish. Nothing was changed. Use another empty machine.`,
    );
  return dir;
}

try {
  const dir = openTrial();
  if (Boolean(env.ARKBRAIN_KEY_FILE) !== Boolean(env.ARKBRAIN_TENANT))
    throw new Error("Set both ARKBRAIN_KEY_FILE and ARKBRAIN_TENANT, or none.");
  const install = {
    ...{ project: PREVIOUS.project, api: PREVIOUS.api, tables: PREVIOUS.tables },
    ...{ door: DOOR_PORT, stack: STACK_PORT },
  };
  const accounts = JSON.parse(readFileSync(`${dir}/accounts.json`, "utf8"));
  const { email, password } = accounts.find(({ access }) => access === "full access");
  await queueNote(install, { email, password }, `${dir}/old.env`, {
    tenant: env.ARKBRAIN_TENANT || randomUUID(),
    key: env.ARKBRAIN_KEY_FILE
      ? readFileSync(env.ARKBRAIN_KEY_FILE, "utf8").trim()
      : randomBytes(32).toString("hex"),
  });
  console.log("One note waits for Arkbrain.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
