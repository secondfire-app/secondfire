// What the trial install holds besides the invented people of the rehearsal: accounts with limits,
// a check that runs on time, a note that waits for Arkbrain, and many files.
import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { docker, quote, sql, wait } from "../rehearsal/client.mjs";
import { createBot, findComputer, signIn } from "../rehearsal/data.mjs";
import { HOST } from "../rehearsal/previous-install.mjs";
import { setValues } from "./options.mjs";

export const HELPER = "debian:trixie-slim";
const REFUSAL = "This surface is not available on this address.";
/** What fill-volume.pl makes at scale 1. */
const FULL = { files: 423_985, bytes: 9_526e6 };

/**
 * Who plays the invented people of the rehearsal. Marta owns the Studio and keeps the full app.
 * Ada and Elena get only what the server grants, like accounts for tests.
 */
export const ROLES = {
  ada: { name: "marta", access: "full access" },
  ivo: { name: "ada", access: "limited" },
  gaia: { name: "elena", access: "limited" },
};

/** With limits an account enters only a space of its own membership: Elena's is not the Studio. */
const spaceOf = (who, data) => (who === "gaia" ? data.other : data.space);

/** The settings that limit the accounts. Both versions read these names. */
export function limitAccounts(install, data, files) {
  const [[organization]] = sql(
    install.project,
    `SELECT "organizationId" FROM spaces WHERE id = ${quote(data.space)}`,
  );
  const ids = Object.keys(ROLES).map((name) => data.accounts[name].id);
  for (const file of files)
    setValues(file, {
      SECONDFIRE_WEB_ALIAS_ORIGIN: `https://${HOST}`,
      SECONDFIRE_WEB_ALIAS_ORGANIZATION_ID: organization,
      SECONDFIRE_WEB_ALIAS_SPACE_ID: data.space,
      SECONDFIRE_WEB_ALIAS_ALLOWED_USER_IDS: ids.join(","),
      SECONDFIRE_WEB_ALIAS_FULL_ACCESS_USER_IDS: data.accounts.ada.id,
    });
}

/** A limited account reads its chats and is refused a new one. The full one makes it. */
export async function checkLimits(install, data) {
  const people = await signIn(install, data.accounts);
  const url = `${install.api}/chats`;
  for (const [who, { name, access }] of Object.entries(ROLES)) {
    const read = await people[who].call("GET", url, { space: spaceOf(who, data) });
    if (read.status !== 200) throw new Error(`${name} cannot read the chats: ${read.status}`);
    const made = await people[who].call("POST", url, {
      ...{ space: spaceOf(who, data), json: { name: "Made with the limits on" } },
    });
    const right =
      access === "limited"
        ? made.status === 403 && made.data?.error === REFUSAL
        : made.status >= 200 && made.status < 300;
    if (!right) throw new Error(`${name} (${access}) got ${made.status} for a new chat`);
  }
}

/** Every account signs in from its own address and reads its chats there. */
export async function checkAddresses(install, data, addresses) {
  const accounts = Object.fromEntries(
    Object.entries(ROLES).map(([who, { name }]) => [
      who,
      { ...data.accounts[who], address: addresses[name] },
    ]),
  );
  for (const [who, person] of Object.entries(await signIn(install, accounts))) {
    const { status } = await person.call("GET", `${install.api}/chats`, {
      space: spaceOf(who, data),
    });
    if (status !== 200) throw new Error(`${ROLES[who].name} cannot enter from its address`);
  }
}

/** Elena has one bot, and its computer remembers a command that somebody typed. */
export async function writeHistory(install, data) {
  const { gaia } = await signIn(install, data.accounts);
  const { botId } = data.stopped;
  const own = sql(
    install.project,
    `SELECT id FROM bots WHERE "userId" = ${quote(data.accounts.gaia.id)}`,
  ).flat();
  if (own.join() !== botId) throw new Error(`Elena has ${own.length} bots instead of one`);
  const { container, home } = await findComputer(install, gaia, data.other, botId);
  docker(["exec", "-i", "-w", home, container, "bash", "-c", "cat > .bash_history"], {
    input: "echo 'an invented command'\n",
  });
}

/** The format in which the app keeps a secret, bound to the id of its row. */
export function seal(plaintext, id, encryptionKey) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(encryptionKey, salt, 32, { N: 16_384, r: 8, p: 1, maxmem: 1 << 26 });
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(id));
  const text = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `v2:${Buffer.concat([salt, iv, cipher.getAuthTag(), text]).toString("base64")}`;
}

/**
 * The first note of a new bot, in an organization whose memory is in Arkbrain. Nobody listens on
 * the socket, so the app keeps the note in its queue and tries again until somebody does. Only the
 * connection is written by hand: the app makes one only after Arkbrain answered.
 */
export async function queueNote(install, owner, envFile, { tenant, key }) {
  const { ada } = await signIn(install, { ada: owner });
  const { id: organization, defaultSpaceId: space } = await ada.rpc("organizations/create", {
    name: "Archive",
  });
  const settings = readFileSync(envFile, "utf8");
  const encryptionKey = /^ENCRYPTION_KEY=(.*)$/m.exec(settings)[1];
  const socket = /_ARKBRAIN_ALLOWED_SOCKETS=(.*)$/m.exec(settings)[1];
  const secret = randomBytes(12).toString("hex");
  const url = `http+unix://${encodeURIComponent(socket)}`;
  sql(
    install.project,
    `BEGIN;
     INSERT INTO secrets (id, "organizationId", kind, ciphertext)
     VALUES (${[secret, organization, "organization-memory", seal(key, secret, encryptionKey)].map(quote).join(", ")});
     INSERT INTO ${install.tables}_organization_memory_connections
       (organization_id, provider, base_url, tenant_id, secret_id, status, settings, revision)
     VALUES (${[organization, "arkbrain", url, tenant, secret, "active", '{"enclave_allowed":false}'].map(quote).join(", ")}, 1);
     COMMIT;`,
  );
  const bot = await createBot(ada, space, "Moss", "team");
  const waiting = sql(
    install.project,
    `SELECT bot_id FROM ${install.tables}_arkbrain_bot_seeds WHERE bot_id = ${quote(bot.id)}`,
  );
  if (waiting.length !== 1) throw new Error("The note is not in the queue for Arkbrain");
}

/** Runs `true` on the computer of a bot and writes one line in its chat each time. No model. */
export async function startCheck(install, data, everyMinutes) {
  const { ada } = await signIn(install, data.accounts);
  const { botId } = data.computer;
  const options = { space: data.space };
  const { id } = await ada.rpc(
    "routines/create",
    {
      ...{ botId, name: "Check", prompt: "Do nothing.", active: true, notify: false },
      watch: { kind: "command", command: "true", everyMinutes, loud: true },
    },
    options,
  );
  for (const until = Date.now() + 120_000; ; await wait(1000)) {
    const check = (await ada.rpc("routines/list", { botId }, options)).find(
      (routine) => routine.id === id,
    );
    if (check?.watchState?.outcome === "baseline") return id;
    if (!check?.active || Date.now() > until)
      throw new Error(`The check did not run: ${check?.watchState?.detail ?? "no result"}`);
  }
}

/** Moves the next start of the check: the row and its job must name the same moment. */
export function moveCheck(install, id, minutes) {
  const due = new Date(Date.now() + minutes * 60_000).toISOString();
  const payload = JSON.stringify({ routineId: id, scheduledFor: due });
  sql(
    install.project,
    `BEGIN;
     UPDATE routines SET "nextRunAt" = ${quote(due.slice(0, -1))} WHERE id = ${quote(id)};
     SELECT 1 FROM graphile_worker.add_job('routine.wakeup', ${quote(payload)}::json,
       run_at => ${quote(due)}::timestamptz, job_key => ${quote(`routine:${id}`)});
     COMMIT;`,
  );
  return due;
}

/** Many files in the volume of the app, beside those of the bots. */
export function fillFiles(install, files, gigabytes) {
  const program = readFileSync(new URL("../rehearsal/fill-volume.pl", import.meta.url), "utf8");
  docker(
    [
      ...["run", "--rm", "-i", "--pull", "never", "--network", "none"],
      ...["-v", `${install.project}_appdata:/v`, "-w", "/v", HELPER, "perl", "-", "fill"],
      ...[String(files / FULL.files), String((gigabytes * 1e9) / FULL.bytes)],
    ],
    { input: program },
  );
}
