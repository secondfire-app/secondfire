// The options of the trial install that take the shape of a certain host: its addresses, the
// services that it keeps off, and its own Compose files. The usual values are invented.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HOST, SLEEPING } from "../rehearsal/previous-install.mjs";

const SITE = `https://${HOST}`;
/** The files that writeHost makes. */
const MADE = ["compose.override.yml", "mail-key.compose.yml", "mail-filter.compose.yml"];
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const list = (text) =>
  (text || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

const wrong = (text) => new Error(`${text} Nothing was changed.`);

function origins(name, text) {
  return list(text).map((entry) => {
    if (URL.parse(entry)?.origin !== entry || !entry.startsWith("https://"))
      throw wrong(`${name} takes addresses like https://entry.example.`);
    return entry;
  });
}

/**
 * ACCOUNT_ADDRESSES="ada=https://entry.example": where each account enters. The app admits an
 * address other than the site's only from both lists of additional addresses.
 */
export function readAddresses(env, names) {
  const extra = origins("RAKAZO_EXTRA_AUTH_ORIGINS", env.RAKAZO_EXTRA_AUTH_ORIGINS);
  const transition = origins(
    "SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS",
    env.SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS,
  );
  if (transition.includes(SITE)) throw wrong(`${SITE} is the site, not an additional address.`);
  // Compose reads the shell before the environment file, and 0.40.0 does not start with additional
  // addresses and no limits yet: from here on only the environment file has them.
  delete env.RAKAZO_EXTRA_AUTH_ORIGINS;
  delete env.SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS;
  const accounts = Object.fromEntries(names.map((name) => [name, SITE]));
  for (const entry of list(env.ACCOUNT_ADDRESSES)) {
    const [name, address] = entry.split("=");
    if (!names.includes(name))
      throw wrong(`ACCOUNT_ADDRESSES knows only these accounts: ${names.join(", ")}.`);
    [accounts[name]] = origins("ACCOUNT_ADDRESSES", address);
    if (address !== SITE && !(extra.includes(address) && transition.includes(address)))
      throw wrong(
        `Add the address of ${name} to RAKAZO_EXTRA_AUTH_ORIGINS and SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS.`,
      );
  }
  const hosts = [...new Set([...extra, ...transition])]
    .filter((address) => address !== SITE)
    .map((address) => new URL(address).host);
  return { accounts, extra, transition, hosts };
}

/** OFF_SERVICES="name:api,name": with ":" we make a service that sleeps beside that one. */
export function readOffServices(text) {
  const services = text ? list(text).map((entry) => entry.split(":")) : SLEEPING;
  if (!services.length || !services.flat().every((name) => NAME.test(name)))
    throw wrong("OFF_SERVICES takes names of services, like model-api:api,model-worker:worker.");
  return {
    names: services.map(([name]) => name),
    sleeping: services.filter(([, beside]) => beside),
  };
}

/** ARKBRAIN_SOCKET_NAME: only a name, because the folder is another option. */
export function readSocketName(text) {
  const name = text || "memory.sock";
  if (!NAME.test(name)) throw wrong("ARKBRAIN_SOCKET_NAME takes the name of a file, no folder.");
  return name;
}

/** HOST_COMPOSE_FILES="name,name=source": the source is one of MADE, or a file of this machine. */
export function readComposeFiles(text) {
  const files = (text ? list(text) : MADE).map((entry) => {
    const [name, source = name] = entry.split("=");
    if (!NAME.test(name)) throw wrong(`HOST_COMPOSE_FILES has a name that is not good: ${name}.`);
    if (MADE.includes(source)) return { name, made: source };
    if (!path.isAbsolute(source))
      throw wrong(`HOST_COMPOSE_FILES needs name=/full/path, or one of ${MADE.join(", ")}.`);
    return { name, text: readFileSync(source, "utf8") };
  });
  if (!files.length) throw wrong("HOST_COMPOSE_FILES is empty.");
  return files;
}

/** Gives the files of a host the names that were asked, and adds the others. */
export function placeComposeFiles(folder, files) {
  const made = Object.fromEntries(
    MADE.map((name) => [name, readFileSync(`${folder}/${name}`, "utf8")]),
  );
  for (const name of MADE) rmSync(`${folder}/${name}`);
  for (const file of files) writeFileSync(`${folder}/${file.name}`, file.text ?? made[file.made]);
}

/** Changes or adds settings in an environment file. */
export function setValues(file, values) {
  const kept = readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line && !Object.hasOwn(values, line.split("=")[0]));
  const added = Object.entries(values).map(([name, value]) => `${name}=${value}`);
  writeFileSync(file, `${[...kept, ...added].join("\n")}\n`);
}

/** The front door sends the additional addresses to the app, as it does for its second one. */
export function openDoor(file, hosts) {
  const text = readFileSync(file, "utf8");
  const end = text.lastIndexOf("    respond 404\n}");
  const target = /reverse_proxy (\S+:5173) \{/.exec(text)?.[1];
  if (end < 0 || !target) throw new Error("The front door has another shape");
  const routes = hosts.map(
    (host, index) => `    @additional${index} host ${host}
    handle @additional${index} {
        reverse_proxy ${target} {
            header_up Host ${host}
            header_up X-Forwarded-Host ${host}
            header_up X-Forwarded-Proto https
            header_up -Forwarded
        }
    }

`,
  );
  writeFileSync(file, text.slice(0, end) + routes.join("") + text.slice(end));
}
