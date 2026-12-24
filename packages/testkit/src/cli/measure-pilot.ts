import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Measured } from "../pilot/measure.js";
import { measure, report } from "../pilot/measure.js";
import type { Pieces } from "../pilot/stand-in.js";
import { disposableDatabaseEnv, startPostgres } from "./postgres.js";

const USAGE = `Usage: pnpm secondfire:measure-pilot [options]
18 invented jobs, one at a time: 3 kinds, 3 rounds, with the bot's ordinary tools and with Pilot.

Without --server everything runs on this machine with a model that plays a part, to weigh Pilot's
own pieces. It needs Docker for a database (or CI_POSTGRES_URL), a Chromium in
SECONDFIRE_PILOT_CHROMIUM and the packaged Freefall in SECONDFIRE_FREEFALL_WORKER.
  --answer-ms=<n>        How long the stand-in model takes for each answer (default: 0)

With --server the jobs run on a real installation, on the bot's saved model: this spends its usage.
  --server=<url>         The installation
  --bot=<id>             A bot with its own computer, where the person already turned Pilot on
  --exec="<prefix>"      How to run a program on that computer, e.g. "docker exec -i my-computer"
  SECONDFIRE_MEASURE_COOKIE holds the signed-in person's cookie. It is never printed.

  --rounds=<n>           Rounds of the three kinds (default: 3)
  --out=<folder>         Where the report goes (default: test-report/pilot)`;

const { values } = parseArgs({
  options: {
    server: { type: "string" },
    bot: { type: "string" },
    exec: { type: "string" },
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
    if (!values.bot || !values.exec) throw new Error(`--bot and --exec are needed.\n\n${USAGE}`);
    const server = values.server.replace(/\/$/, "");
    const headers = { cookie: needed("SECONDFIRE_MEASURE_COOKIE"), origin: server };
    const computer = values.exec.split(" ").filter(Boolean);
    const done = await measure({ server, headers, botId: values.bot, computer }, options);
    return save("real", "Pilot and the ordinary tools", done);
  }
  const engine = needed("SECONDFIRE_FREEFALL_WORKER");
  const chromium = needed("SECONDFIRE_PILOT_CHROMIUM");
  const database = await startPostgres();
  try {
    const url = database.getConnectionUri();
    const secret = (use: string) => `synthetic-${use}-secret-at-least-32-characters`;
    Object.assign(process.env, disposableDatabaseEnv(url), {
      SECONDFIRE_PILOT: "1",
      SECONDFIRE_COMPUTER_LAB: "1",
      SECONDFIRE_FREEFALL_BOTS: "[]",
      BETTER_AUTH_SECRET: secret("auth"),
      ENCRYPTION_KEY: secret("encryption"),
      SANDBOX_SUPERVISOR_TOKEN: secret("supervisor"),
      SCREEN_PROXY_SECRET: secret("screen"),
      BETTER_AUTH_URL: "http://127.0.0.1:5173",
      WEB_ORIGIN: "http://127.0.0.1:5173",
      SIGNUPS_ENABLED: "true",
      SIGNUP_ALLOWLIST: "",
      EMAIL_PROVIDER: "none",
      LOG_LEVEL: "error",
      // The stand-in model listens on this machine, as a person's own server would.
      MCP_ALLOW_PRIVATE_ENDPOINT: "true",
    });
    execFileSync("pnpm", ["db:migrate"], { stdio: "pipe", timeout: 600_000 });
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
