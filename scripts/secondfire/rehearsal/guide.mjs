// Runs the command blocks of a guide as they are written there, on an invented install, and
// measures them. Shared by run.mjs, for the move, and update.mjs, for an ordinary update.
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { expectDocker, PROJECT_LABEL } from "../cutover-lib.mjs";
import { docker, wait } from "./client.mjs";

const { env } = process;
export const checkout = path.resolve(import.meta.dirname, "../../..");

export function setting(name) {
  if (!env[name]) throw new Error(`Set ${name}.`);
  return env[name];
}

/** Refuses a machine that is not disposable. Returns the name of its Docker. */
export function requireOwnMachine(...projects) {
  if (!env.CI) throw new Error("This takes over ports, names and volumes. Run it in CI.");
  const dockerName = setting("EXPECT_DOCKER");
  expectDocker(dockerName);
  // A second lock: with CI and EXPECT_DOCKER set by hand, this would take over a real install.
  const taken = new RegExp(`^(${projects.join("|")})([-_]|$)`);
  const present = Object.entries({ ps: "Names", volume: "Name", network: "Name" }).flatMap(
    ([kind, name]) =>
      docker([
        ...(kind === "ps" ? ["ps", "-a"] : [kind, "ls"]),
        ...["--format", `{{.${name}}} {{.Label "${PROJECT_LABEL}"}}`],
      ])
        .split("\n")
        .filter((line) => line.split(" ").some((word) => taken.test(word)))
        .map((line) => `${kind === "ps" ? "container" : kind} ${line.split(" ")[0]}`),
  );
  if (present.length)
    throw new Error(
      `An install is already on this Docker: ${present.join(", ")}. Nothing was changed.`,
    );
  return dockerName;
}

/** The named command blocks of a guide. */
export const readBlocks = (file) =>
  new Map(
    [
      ...readFileSync(`${checkout}/${file}`, "utf8").matchAll(
        /^( *)```bash ([\w-]+)\n([\s\S]*?)^ *```$/gm,
      ),
    ].map(([, indent, name, text]) => [name, text.replaceAll(new RegExp(`^${indent}`, "gm"), "")]),
  );

export const assignments = (values) =>
  Object.entries(values)
    .map(([key, value]) => `${key}='${value}'\n`)
    .join("");

// Files can disappear while Docker scans a live volume. Only the timing report uses these readings.
export async function space(command = docker, pause = wait) {
  async function measure(read) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await pause(500);
      try {
        const value = read();
        if (value) return value;
      } catch {
        // Retry this reading without losing the other one.
      }
    }
    return "unavailable";
  }

  const free = await measure(() => {
    const kb = Number(
      command(["run", "--rm", "debian:trixie-slim", "df", "-Pk", "/"]).split(/\s+/).at(-3),
    );
    if (Number.isFinite(kb)) return `${(kb / 1024 ** 2).toFixed(1)} GB`;
  });
  const volumes = await measure(() =>
    command(["system", "df", "--format", "{{.Type}} {{.Size}}"])
      .split("\n")
      .find((line) => line.startsWith("Local Volumes"))
      ?.split(" ")
      .at(-1),
  );
  return { free, volumes };
}

export class Rehearsal {
  timings = [];
  used = new Set(["shell"]);
  /** What the person's shell remembers from one block to the next: the database that was found. */
  found = "";

  constructor(file, dir) {
    this.blocks = readBlocks(file);
    this.dir = dir;
  }

  /** Runs one block in the shell that the guide prepares. `onText` sees the output as it comes. */
  async run(name, values, { onText, allowFailure = false } = {}) {
    const block = this.blocks.get(name);
    if (!block) throw new Error(`The guide has no command block "${name}".`);
    this.used.add(name);
    const script = `set -euo pipefail\n${assignments(values)}${this.blocks.get("shell")}\n${this.found}\n${block}
echo "$(declare -p DB_OWNER DB_NAME 2>/dev/null)" > '${this.dir}/found'`;
    console.log(`\n=== ${name}\n${block}`);
    this.startedAt = Date.now();
    const output = await new Promise((resolve, reject) => {
      const shell = spawn("bash", ["-c", script], {
        ...{ stdio: ["ignore", "pipe", "pipe"], detached: Boolean(onText) },
      });
      let text = "";
      for (const stream of [shell.stdout, shell.stderr])
        stream.setEncoding("utf8").on("data", (part) => {
          text += part;
          process.stdout.write(part);
          onText?.(text, shell);
        });
      shell.on("error", reject);
      shell.on("close", (code) =>
        code === 0 || allowFailure
          ? resolve(text)
          : reject(new Error(`"${name}" of the guide failed (${code})`)),
      );
    });
    this.finishedAt = Date.now();
    if (!/^OK$/m.test(output)) throw new Error("The shell of the guide did not print OK.");
    if (!allowFailure) this.found = readFileSync(`${this.dir}/found`, "utf8");
    const seconds = (this.finishedAt - this.startedAt) / 1000;
    this.timings.push({ step: name, seconds, ...(await space()) });
    return output;
  }

  async stage(text, work) {
    console.log(`\n##[group]${text}`);
    const started = Date.now();
    const result = await work();
    this.timings.push({ step: `(rehearsal) ${text}`, seconds: (Date.now() - started) / 1000 });
    console.log(`##[endgroup]\nPassed: ${text}`);
    return result;
  }

  /** Writes the times where GitHub shows them. */
  summary(title, notes, rows, error) {
    const text = [
      `## ${title}: ${error ? `FAILED: ${error.message.split("\n")[0]}` : "passed"}`,
      "",
      ...[notes, ""],
      ...["| Site closed | Time |", "| --- | --- |"],
      ...rows.map(([name, seconds]) => `| ${name} | ${minutes(seconds)} |`),
      "",
      ...["| Step | Time | Volumes | Free disk |", "| --- | --- | --- | --- |"],
      ...this.timings.map(
        ({ step, seconds, free = "", volumes = "" }) =>
          `| ${step} | ${minutes(seconds)} | ${volumes} | ${free} |`,
      ),
      "",
    ].join("\n");
    console.log(text);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text);
    const forgotten = [...this.blocks.keys()].filter((name) => !this.used.has(name));
    console.log(`Command blocks of the guide not used here: ${forgotten.join(", ") || "none"}`);
  }
}

export const minutes = (seconds) => `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;

/** The services of a project that run now. */
export const services = (project) =>
  docker([
    ...["ps", "--filter", `label=${PROJECT_LABEL}=${project}`],
    ...["--format", '{{.Label "com.docker.compose.service"}}'],
  ])
    .split("\n")
    .filter(Boolean)
    .sort();

/** By label: Compose, killed while it makes a container again, leaves a name with letters before it. */
export const containerOf = (project, service) =>
  docker([
    ...["ps", "-q", "--filter", `label=${PROJECT_LABEL}=${project}`],
    ...["--filter", `label=com.docker.compose.service=${service}`],
  ]);

/** The port of this machine behind which a container answers. */
export const portOf = (container, inside) =>
  Number(
    docker(["port", container, String(inside)])
      .split("\n")[0]
      .split(":")
      .at(-1),
  );

/** What the containers say, without the environment of any of them. */
export function logs() {
  for (const name of docker(["ps", "-a", "--format", "{{.Names}}"]).split("\n")) {
    console.log(`##[group]Log of ${name}`);
    console.log(docker(["inspect", "-f", "{{.State.Status}} {{.State.ExitCode}}", name]));
    const log = docker(["logs", "--tail", "60", name], { allowFailure: true, errors: true });
    console.log(log);
    console.log("##[endgroup]");
  }
}
