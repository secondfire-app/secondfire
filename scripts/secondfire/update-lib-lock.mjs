// One update script at a time on an install, for as long as it runs.
//
// The lock is a container that waits for its input to end. The input ends when the script does, in
// whatever way, so a killed script leaves nothing behind. Docker lets one container have the name,
// so it holds for everybody who uses this Docker, from any terminal and with any files.
import { spawn } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { docker } from "./cutover-lib.mjs";

const COMMAND = "secondfire.command";
/** How long a script that was just killed can need to let go. */
const PATIENCE = 10_000;

/** Starts the container. Returns how to end it, or what Docker said when it did not start. */
async function take(name, image) {
  const command = path.basename(process.argv[1] ?? "");
  const holder = spawn(
    "docker",
    [
      ...["run", "--rm", "-i", "--name", name, "--label", `${COMMAND}=${command}`],
      ...["--pull", "never", "--network", "none", image, "bash", "-c", "echo held; exec cat"],
    ],
    // In a group of its own, so Ctrl+C and a lost connection do not reach it.
    { detached: true, stdio: ["pipe", "pipe", "pipe"] },
  );
  const ended = new Promise((resolve) => {
    holder.on("error", resolve);
    holder.on("close", resolve);
  });
  holder.stdin.on("error", () => {});
  let refused = "";
  holder.stderr.setEncoding("utf8").on("data", (text) => {
    refused += text;
  });
  const held = await Promise.race([
    new Promise((resolve) => holder.stdout.once("data", () => resolve(true))),
    ended.then(() => false),
  ]);
  if (!held) return { refused: refused.trim() };
  return {
    release() {
      holder.stdin.end();
      return ended;
    },
  };
}

/** Holds the install for this script, or stops before anything is touched. */
export async function lock({ project, helperImage }) {
  const name = `${project}-update-lock`;
  const until = Date.now() + PATIENCE;
  for (;;) {
    const { release, refused } = await take(name, helperImage);
    if (release) return release;
    const { status, stdout } = docker([
      ...["inspect", "-f"],
      ...[`{{.Id}}\t{{.State.Running}}\t{{index .Config.Labels "${COMMAND}"}}`, name],
    ]);
    const [id, running, command] = status === 0 ? stdout.trim().split("\t") : [];
    if (Date.now() > until) {
      if (!id) throw new Error(`The update cannot be kept to one script at a time: ${refused}`);
      if (running === "true")
        throw new Error(
          `${command} is still working on "${project}", perhaps for a connection that dropped. This command changed nothing. Wait until "docker ps -q --filter name=${name}" prints nothing, then follow "If the connection drops" in update-and-return.md. Do not remove that container.`,
        );
      // Only a crash of the machine leaves it, because Docker did not see it end.
      if (docker(["rm", id]).status !== 0) throw new Error(`Remove the container ${name}.`);
    }
    await sleep(500);
  }
}
