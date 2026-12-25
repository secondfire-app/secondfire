#!/usr/bin/env node
// Makes a complete invented install of 0.40.0 on an empty Linux machine, to try the scripts of a
// server far from the real site. Never builds or downloads an image. How to use it, and every
// setting: docs/secondfire/trial-install.md.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expectDocker, imageExists } from "../cutover-lib.mjs";
import { docker } from "../rehearsal/client.mjs";
import { keepWriting, seed } from "../rehearsal/data.mjs";
import {
  DOOR_PORT,
  HOST,
  PREVIOUS,
  READY,
  REVISION,
  STACK_PORT,
  writeHost,
} from "../rehearsal/previous-install.mjs";
import {
  checkAddresses,
  checkLimits,
  fillFiles,
  HELPER,
  limitAccounts,
  moveCheck,
  ROLES,
  startCheck,
  writeHistory,
} from "./content.mjs";
import { refuseBusyPorts, refuseInstalledMachine } from "./empty-machine.mjs";
import {
  openDoor,
  placeComposeFiles,
  readAddresses,
  readComposeFiles,
  readOffServices,
  readSocketName,
  setValues,
} from "./options.mjs";
import { composeOf, restartWithNewSettings, startPrevious } from "./start-previous.mjs";

const { env } = process;
const setting = (name) => {
  if (!env[name]) throw new Error(`Set ${name}. Nothing was changed.`);
  return env[name];
};
const number = (name, usual, min, max) => {
  const value = Number(env[name] || usual);
  if (!(value >= min && value <= max))
    throw new Error(`${name} must be from ${min} to ${max}. Nothing was changed.`);
  return value;
};

/** Reads and checks everything before the first change. */
async function readSettings() {
  const dockerName = setting("EXPECT_DOCKER");
  expectDocker(dockerName);
  refuseInstalledMachine();
  if (process.platform !== "linux") throw new Error("This needs Linux. Nothing was changed.");
  const dir = path.resolve(setting("TRIAL_DIR"));
  const previousCheckout = path.resolve(setting("PREVIOUS_CHECKOUT"));
  const files = number("FILES", 416_000, 1000, 5_000_000);
  const gigabytes = number("GIGABYTES", 9, 0.01, 500);
  const everyMinutes = number("CHECK_EVERY_MINUTES", 5, 5, 1440);
  if (!Number.isInteger(everyMinutes)) throw new Error("CHECK_EVERY_MINUTES must be whole.");
  const dueMinutes = number("CHECK_DUE_MINUTES", everyMinutes, 0.5, 10_080);
  const addresses = readAddresses(
    env,
    Object.values(ROLES).map(({ name }) => name),
  );
  const off = readOffServices(env.OFF_SERVICES);
  const composeFiles = readComposeFiles(env.HOST_COMPOSE_FILES);
  const socket = {
    dir: path.resolve(env.ARKBRAIN_SOCKET_DIR || `${dir}/memory-socket`),
    name: readSocketName(env.ARKBRAIN_SOCKET_NAME),
    gid: number("ARKBRAIN_SOCKET_GID", process.getgid(), 0, 2 ** 31),
  };
  if (env.ARKBRAIN_SOCKET_DIR && !statSync(socket.dir, { throwIfNoEntry: false })?.isDirectory())
    throw new Error("ARKBRAIN_SOCKET_DIR must be a folder that is here. Nothing was changed.");

  const head = spawnSync("git", ["-C", previousCheckout, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).stdout?.trim();
  if (!head?.startsWith(REVISION))
    throw new Error(`PREVIOUS_CHECKOUT must be at commit ${REVISION}. Nothing was changed.`);
  const image = env.IMAGE || "secondfire/app";
  const tags = { previous: env.PREVIOUS_TAG || head, next: env.NEXT_TAG || READY };
  const compose = readFileSync(`${previousCheckout}/infra/compose/docker-compose.prod.yml`, "utf8");
  const pinned = (name) => new RegExp(`\\{${name}:-([^}]+)\\}`).exec(compose)[1];
  const missing = [
    `${image}:${tags.previous}`,
    `secondfire/computer:${tags.previous}`,
    ...[pinned("POSTGRES_IMAGE"), pinned("CADDY_IMAGE"), "busybox:1", "caddy:2.11.9", HELPER],
  ].filter((name) => !imageExists(name));
  if (missing.length)
    throw new Error(`Load these images first: ${missing.join(", ")}. Nothing was changed.`);

  await refuseBusyPorts();
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).length) throw new Error(`${dir} must be empty. Nothing was changed.`);
  const free = docker([
    ...["run", "--rm", "--pull", "never", "--network", "none", HELPER, "df", "-Pk", "/"],
  ]);
  const freeGigabytes = (Number(free.split(/\s+/).at(-3)) * 1024) / 1e9;
  if (freeGigabytes < gigabytes + 3)
    throw new Error(
      `Docker has ${freeGigabytes.toFixed(1)} GB free, and this needs ${gigabytes + 3}. Nothing was changed.`,
    );
  return {
    ...{ dockerName, dir, previousCheckout, files, gigabytes, everyMinutes, dueMinutes },
    ...{ addresses, off, composeFiles, socket, image, tags },
  };
}

/** The additional addresses, for the sign-in and for the web server of the app. */
function addressSettings(file) {
  const hosts = /^RAKAZO_ALLOWED_HOSTS=(.*)$/m.exec(readFileSync(file, "utf8"))[1];
  return {
    RAKAZO_EXTRA_AUTH_ORIGINS: s.addresses.extra.join(","),
    RAKAZO_ALLOWED_HOSTS: [hosts, ...s.addresses.hosts].join(","),
  };
}

const started = Date.now();
const step = async (text, work) => {
  const from = Date.now();
  const result = await work();
  console.log(`${text}: ${Math.round((Date.now() - from) / 1000)} s`);
  return result;
};

const s = await readSettings().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
const { dir } = s;
const checkout = path.resolve(import.meta.dirname, "../../..");
const secret = (name, text) => writeFileSync(`${dir}/${name}`, text, { mode: 0o600, flag: "wx" });
try {
  const values = writeHost({
    ...{ dir, tools: checkout, checkout: env.NEXT_CHECKOUT || checkout, image: s.image },
    ...{ previousCheckout: s.previousCheckout, tags: s.tags, dockerName: s.dockerName },
    ...{ sleeping: s.off.sleeping, socket: s.socket },
  });
  const envFiles = [values.OLD_ENV, values.NEW_ENV];
  // A computer that nobody uses would turn itself off after ten minutes.
  for (const file of envFiles) setValues(file, { SANDBOX_IDLE_MS: 0, ...addressSettings(file) });
  for (const folder of [values.OLD_HOST, values.NEW_HOST])
    placeComposeFiles(folder, s.composeFiles);
  openDoor(`${dir}/door.Caddyfile`, s.addresses.hosts);
  const hostFiles = s.composeFiles.map(({ name }) => name);
  const compose = composeOf(values, hostFiles);
  await step("0.40.0 starts", () => startPrevious(compose, dir, s.off.names));
  const install = {
    ...{ project: PREVIOUS.project, api: PREVIOUS.api, tables: PREVIOUS.tables },
    ...{ door: DOOR_PORT, stack: STACK_PORT },
  };
  const data = await step("People, bots and two computers", () =>
    seed(install, {
      emails: Object.fromEntries(Object.entries(ROLES).map(([who, { name }]) => [who, name])),
      guestComputer: true,
    }),
  );
  await writeHistory(install, data);
  const accounts = Object.entries(data.accounts).map(([who, { email, password }]) => ({
    ...{ access: ROLES[who].access, email, password },
    address: s.addresses.accounts[ROLES[who].name],
  }));
  secret("accounts.json", `${JSON.stringify(accounts, null, 2)}\n`);
  await step("Two accounts get limits", async () => {
    limitAccounts(install, data, envFiles);
    for (const file of envFiles)
      setValues(file, {
        SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS: s.addresses.transition.join(","),
      });
    restartWithNewSettings(compose, s.off.names);
    await checkLimits(install, data);
    await checkAddresses(install, data, s.addresses.accounts);
  });
  const check = await step("The check starts", () => startCheck(install, data, s.everyMinutes));
  await step("Files", () => fillFiles(install, s.files, s.gigabytes));
  await step("A program writes without a pause", () => keepWriting(install, data));
  const due = moveCheck(install, check, s.dueMinutes);
  writeFileSync(
    `${dir}/guide-values.sh`,
    Object.entries({
      ...values,
      OFF_SERVICES: s.off.names.join(" "),
      HOST_COMPOSE_FILES: hostFiles.join(" "),
    })
      .map(([name, value]) => `${name}='${value}'\n`)
      .join(""),
  );
  console.log(`
Ready in ${Math.round((Date.now() - started) / 1000)} s. The site answers on 127.0.0.1:${DOOR_PORT}, for the host name ${HOST}.
Accounts and passwords, for you only: ${dir}/accounts.json
Values for the guide of the installation: ${dir}/guide-values.sh
Arkbrain is expected on the socket ${s.socket.dir}/${s.socket.name}. Queue its note with queue-note.mjs, right before the site closes.
The check starts next at ${due}, then every ${s.everyMinutes} minutes.`);
} catch (error) {
  console.error(
    `${error.message}\nThe install is not complete. Do not repair it: throw this machine away and start with an empty one.`,
  );
  process.exitCode = 1;
}
