// Starts the invented install of the previous version, with images that are already loaded.
import { docker } from "../rehearsal/client.mjs";
import { DATABASE, LEFTOVER, PREVIOUS, startFrontDoor } from "../rehearsal/previous-install.mjs";

/**
 * Docker Compose with the files of the previous version, in the order of a real host. The first
 * file of the host comes before the presets, the others after them.
 */
export function composeOf({ OLD, OLD_PRESET, OLD_HOST, OLD_ENV }, [first, ...others]) {
  const files = [
    `${OLD}/infra/compose/docker-compose.prod.yml`,
    `${OLD_PRESET}/docker-compose.pilot.yml`,
    `${OLD}/infra/compose/docker-compose.prod.docker.yml`,
    `${OLD_HOST}/${first}`,
    `${OLD_PRESET}/docker-compose.desktop-downloads.yml`,
    `${OLD_PRESET}/docker-compose.arkbrain-socket.yml`,
    ...others.map((name) => `${OLD_HOST}/${name}`),
    `${OLD_PRESET}/docker-compose.mobile-updates.yml`,
  ];
  const before = ["compose", "-p", PREVIOUS.project, "--env-file", OLD_ENV];
  return (args, env) => docker([...before, ...files.flatMap((file) => ["-f", file]), ...args], env);
}

const UP = ["up", "--no-deps", "--no-build", "--pull", "never"];

export function startPrevious(compose, dir, off) {
  const inPostgres = (...args) => compose(["exec", "-T", "postgres", ...args]);
  // The PostgreSQL container was made before the environment file named a database: see LEFTOVER.
  compose([...UP, "-d", "--wait", "postgres"], { env: { POSTGRES_DB: "" } });
  inPostgres("createdb", "-U", "rakazo", DATABASE);
  for (const once of ["migrate", "data-init", "computer"])
    compose([...UP, "--exit-code-from", once, once]);
  inPostgres("dropdb", "-U", "rakazo", LEFTOVER);
  inPostgres("createdb", "-U", "rakazo", "-T", DATABASE, LEFTOVER);
  for (const service of ["supervisor", "api", "worker", "web", "caddy"])
    compose([...UP, "-d", "--wait", service]);
  stopFirst(compose, off);
  startFrontDoor(dir);
}

/** Makes api and worker again with the environment file of now, and what lives in their network. */
export function restartWithNewSettings(compose, off) {
  for (const service of ["api", "worker"]) compose([...UP, "-d", "--wait", service]);
  stopFirst(compose, off);
}

/** The first service that is off was stopped by a person, the others were never started. */
function stopFirst(compose, [name]) {
  compose([...UP, "-d", "--force-recreate", name]);
  compose(["stop", "-t", "1", name]);
}
