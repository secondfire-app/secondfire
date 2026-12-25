// The lock of the trial install: it starts only on a machine that has nothing of Secondfire.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import net from "node:net";
import { PROJECT_LABEL } from "../cutover-lib.mjs";
import { docker } from "../rehearsal/client.mjs";
import { DOOR_PORT, PREVIOUS, STACK_PORT } from "../rehearsal/previous-install.mjs";

const NAMES = [PREVIOUS.project, "secondfire", "rakazo"].join("|");
/**
 * Names, projects and images of an install, from any registry, and the volumes that only it has,
 * under any project name. Images without a container are no install: the preparation needs them.
 */
const OURS = new RegExp(
  `(^|/)(${NAMES})([-_./:@]|$)|(^|_)(appdata|webassets|pitrspool|tailscale-ingress-state)$|-cutover$|-aside-.+-[0-9]|^managed=true$`,
);
/** Names that other programs use too. Only an install has all of a group in one project. */
const TOGETHER = [
  ["postgres", "pgdata"],
  ["postgres", "ingress"],
];

/** Volumes that say nothing alone, and are an install together. */
function stackVolumes(names) {
  const all = new Set(names);
  return names.filter((name) =>
    TOGETHER.some(
      (group) =>
        name.endsWith(`_${group[0]}`) &&
        group.every((key) => all.has(name.slice(0, -group[0].length) + key)),
    ),
  );
}

/** Everything of an install, running or not, that is on this Docker. Changes nothing. */
export function installOnThisDocker() {
  const project = `{{.Label "${PROJECT_LABEL}"}}`;
  const list = (kind, args, format) =>
    docker([...args, "--format", format])
      .split("\n")
      .filter((line) => line.split(" ").some((word) => OURS.test(word)))
      .map((line) => `${kind} ${line.split(" ")[0]}`);
  const volumes = docker(["volume", "ls", "--format", "{{.Name}}"]).split("\n");
  const found = [
    ...list(
      "container",
      ["ps", "-a"],
      `{{.Names}} ${project} {{.Image}} managed={{.Label "rakazo.managed"}}`,
    ),
    ...list("volume", ["volume", "ls"], `{{.Name}} ${project}`),
    ...stackVolumes(volumes).map((name) => `volume ${name}`),
    ...list("network", ["network", "ls"], `{{.Name}} ${project}`),
  ];
  return [...new Set(found)];
}

export function refuseInstalledMachine() {
  const present = installOnThisDocker();
  if (present.length)
    throw new Error(
      `Secondfire is already on this Docker: ${present.join(", ")}. Nothing was changed. Use an empty machine.`,
    );
}

/** The ports of a real site: something that answers there is not ours to replace. */
export async function refuseBusyPorts() {
  for (const port of [DOOR_PORT, STACK_PORT]) {
    const free = await new Promise((resolve) => {
      const server = net.createServer();
      server.once("error", () => resolve(false));
      server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
    });
    if (!free)
      throw new Error(`Port ${port} is in use. Nothing was changed. Use an empty machine.`);
  }
}

/** Makes the folder of the trial, once nothing can refuse the machine any more. */
export function makeFolder(dir, { free, needed }) {
  if (existsSync(dir) && readdirSync(dir).length)
    throw new Error(`${dir} must be empty. Nothing was changed.`);
  if (free < needed)
    throw new Error(
      `Docker has ${free.toFixed(1)} GB free, and this needs ${needed}. Nothing was changed.`,
    );
  mkdirSync(dir, { recursive: true });
}
