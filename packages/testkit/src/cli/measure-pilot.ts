import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Measured } from "../pilot/measure.js";
import { measure, report } from "../pilot/measure.js";
import type { Pieces } from "../pilot/stand-in.js";
import { prepareStandIn } from "../pilot/stand-in-env.js";
import { startPostgres } from "./postgres.js";

const USAGE = `Usage: pnpm secondfire:measure-pilot [options]
18 invented jobs, one at a time: 3 kinds, 3 rounds, with the bot's ordinary tools and with Pilot.

Without --server everything runs on this machine with a model that plays a part, to weigh Pilot's
own pieces. It needs Docker for a database (or CI_POSTGRES_URL), a Chromium in
SECONDFIRE_PILOT_CHROMIUM and the packaged Freefall in SECONDFIRE_FREEFALL_WORKER.
  --answer-ms=<n>        How long the stand-in model takes for each answer (default: 0)

With --server the jobs run on a real installation, on the bot's saved model: this spends its usage.
  --server=<url>         The installation
  --bot=<id>             A bot with its own computer, where the person already turned Pilot on
  --exec="<prefix>"      How to run a program where the invented site goes, e.g. "ssh my-server"
  --address=<ip>         An address of that machine which the computers of the installation reach
  SECONDFIRE_MEASURE_COOKIE holds the signed-in person's cookie. It is never printed.

  --rounds=<n>           Rounds of the three kinds (default: 3)
  --out=<folder>         Where the report goes (default: test-report/pilot)`;

const { values } = parseArgs({
  options: {
    server: { type: "string" },
    bot: { type: "string" },
    exec: { type: "string" },
    address: { type: "string" },
    rounds: { type: "string", default: "3" },
    "answer-ms": { type: "string", default: "0" },
    out: { type: "string", default: "test-report/pilot" },
    help: { type: "boolean", default: false },
  },
});

const needed = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing.\n\n${USAGE}`);
  return value;
};

function save(name: string, title: string, done: Measured[], pieces?: Pieces) {
  const total = done.filter(({ way }) => way === "pilot").reduce((sum, job) => sum + job.workMs, 0);
  const weights = Object.entries(pieces ?? {}).map(([piece, times]) => {
    const sum = times.reduce((a, b) => a + b, 0);
    return `| ${piece} | ${times.length} | ${Math.round(sum / times.length)} | ${(sum / 1000).toFixed(1)} |`;
  });
  const text = report(title, done, [
    ...(weights.length
      ? [
          "",
          `Pieces of all the jobs. Pilot's jobs took ${(total / 1000).toFixed(1)} s in all; "model" counts both ways, and Freefall's checks run beside its plan.`,
          "",
          "| Piece | Times | Mean ms | Sum s |",
          "| --- | --- | --- | --- |",
          ...weights,
        ]
      : []),
  ]);
  mkdirSync(values.out, { recursive: true });
  writeFileSync(path.join(values.out, `${name}.md`), text);
  writeFileSync(path.join(values.out, `${name}.json`), JSON.stringify({ done, pieces }, null, 2));
  console.log(`\n${text}`);
}

async function main() {
  if (values.help) return console.log(USAGE);
  const options = { rounds: Number(values.rounds), log: console.log };
  if (values.server) {
    if (!values.bot || !values.exec || !values.address)
      throw new Error(`--bot, --exec and --address are needed.\n\n${USAGE}`);
    const server = values.server.replace(/\/$/, "");
    const headers = { cookie: needed("SECONDFIRE_MEASURE_COOKIE"), origin: server };
    const place = { run: values.exec.split(" ").filter(Boolean), address: values.address };
    const done = await measure({ server, headers, botId: values.bot, place }, options);
    return save("real", "Pilot and the ordinary tools", done);
  }
  const engine = needed("SECONDFIRE_FREEFALL_WORKER");
  const chromium = needed("SECONDFIRE_PILOT_CHROMIUM");
  const database = await startPostgres();
  try {
    const url = database.getConnectionUri();
    prepareStandIn(url);
    const { openStandIn } = await import("../pilot/stand-in.js");
    const answerMs = Number(values["answer-ms"]);
    const standIn = await openStandIn(url, { engine, chromium, answerMs });
    try {
      const done = await measure(standIn.target, options);
      const title = `Pilot's own weight, with a model that answers in ${answerMs} ms`;
      save(`stand-in-${answerMs}ms`, title, done, standIn.pieces);
    } finally {
      await standIn.close();
    }
  } finally {
    await database.stop();
  }
}

main().then(
  // Connections kept open for a next request must not hold the command.
  () => process.exit(),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
