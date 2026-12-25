// The lock of the trial install: it starts only on a machine that has nothing of Secondfire.
import net from "node:net";
import { PROJECT_LABEL } from "../cutover-lib.mjs";
import { docker } from "../rehearsal/client.mjs";
import { DOOR_PORT, PREVIOUS, STACK_PORT } from "../rehearsal/previous-install.mjs";

const NAMES = [PREVIOUS.project, "secondfire", "rakazo"].join("|");
/** Names, projects and images of an install, and the volumes that it has under any project name. */
const OURS = new RegExp(
  `^(${NAMES})([-_./:]|$)|/(${NAMES})/|(^|_)(appdata|webassets|pitrspool)$|^managed=true$`,
);

/** Everything of an install, running or not, that is on this Docker. Changes nothing. */
export function installOnThisDocker() {
  const project = `{{.Label "${PROJECT_LABEL}"}}`;
  const list = (kind, args, format) =>
    docker([...args, "--format", format])
      .split("\n")
      .filter((line) => line.split(" ").some((word) => OURS.test(word)))
      .map((line) => `${kind} ${line.split(" ")[0]}`);
  return [
    ...list(
      "container",
      ["ps", "-a"],
      `{{.Names}} ${project} {{.Image}} managed={{.Label "rakazo.managed"}}`,
    ),
    ...list("volume", ["volume", "ls"], `{{.Name}} ${project}`),
    ...list("network", ["network", "ls"], `{{.Name}} ${project}`),
  ];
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
