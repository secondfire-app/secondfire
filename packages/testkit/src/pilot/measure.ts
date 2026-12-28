import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type {
  MessageBlock,
  RunsListOutput,
  SecondfirePilot,
  ThreadSnapshot,
  UsageRecord,
} from "@secondfire/contracts";
import { pilotCardTexts } from "@secondfire/contracts";
import { pollUntil } from "@secondfire/core";
import { rpc } from "../screenshots/ios-screenshot-seed.js";
import type { Job, JobState } from "./jobs.js";
import { plan, request, wrong } from "./jobs.js";

const PORT = 8791;
const LOOK_EVERY_MS = 250;
const JOB_LIMIT_MS = 12 * 60_000;
/** More questions than any of these jobs can need: past it nobody answers any more. */
const MAX_CARDS = 8;

type Target = {
  /** The installation, with the headers of the person who asks. */
  server: string;
  headers: Record<string, string>;
  botId: string;
  /** Where the invented site goes. Both the bot's computer and Pilot's own have to reach it there. */
  place: Place;
};
/** A machine: how to run a program on it, such as `ssh NAME`, and one of its addresses. */
export type Place = { run: string[]; address: string };
export type Measured = Job & {
  runId?: string;
  /** Nothing, when the site confirms the result and the bot told it. */
  wrong: string[];
  /** From the request to the end of the answer, without the time a question waited. */
  workMs: number;
  waitMs: number;
  cards: number;
  calls: number;
  tokens: { input: number; cached: number; output: number };
  model?: string;
};

/** A program that goes on by itself there, once `ready` answers. Its process. */
export async function startThere(
  run: string[],
  file: string,
  args: Array<string | number>,
  ready: { url: string; key: string },
) {
  const source = readFileSync(new URL(file, import.meta.url)).toString("base64");
  const started = await python(
    run,
    `
import base64, ssl, subprocess, sys, time, urllib.request
site = subprocess.Popen([sys.executable, "-c", base64.b64decode("${source}").decode(), *${JSON.stringify(args.map(String))}],
                        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                        start_new_session=True)
for _ in range(50):
    time.sleep(0.1)
    try:
        urllib.request.urlopen(urllib.request.Request("${ready.url}", headers={"X-Key": "${ready.key}"}),
                               context=ssl._create_unverified_context()).read()
        print(site.pid)
        break
    except OSError:
        if site.poll() is not None:
            break
`,
  );
  const pid = Number(started);
  if (!pid) throw new Error(`The invented site did not start: is the port of ${ready.url} taken?`);
  return pid;
}

/** What an invented site saw of one job. */
export const stateThere = async <T>(run: string[], url: string, key: string): Promise<T> =>
  JSON.parse(
    await python(
      run,
      `
import ssl, urllib.request
print(urllib.request.urlopen(urllib.request.Request("${url}", headers={"X-Key": "${key}"}),
                             context=ssl._create_unverified_context()).read().decode())
`,
    ),
  );

/** Runs a Python program there. It travels on stdin, so nothing needs quoting on the way. */
function python(run: string[], program: string) {
  const [command, ...args] = [...run, "python3", "-"];
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command!, args, { stdio: ["pipe", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`Exit ${code}`))));
    child.stdin.end(program);
  });
}

/** The invented site, at one address of that machine. */
export async function openSite({ run, address }: Place) {
  const key = randomBytes(16).toString("hex");
  const url = `http://${address}:${PORT}`;
  const pid = await startThere(run, "./site.py", [address, PORT, key], {
    url: `${url}/ready/state`,
    key,
  });
  return {
    url,
    state: (job: string) => stateThere<JobState>(run, `${url}/${job}/state`, key),
    close: () => python(run, `import os, signal; os.kill(${pid}, signal.SIGTERM)`),
  };
}

type Card = Extract<MessageBlock, { kind: "ask" }>;
/** Only what these jobs need: a question about anything else gets a no. */
const expected = (card: Card, address: string) =>
  card.text === pilotCardTexts.job || `${card.text}\n${card.detail}`.includes(`${address}:${PORT}`);

/** All the jobs, one at a time, on the same bot, computer and pages. */
export async function measure(
  { server, headers, botId, place }: Target,
  { rounds, log }: { rounds: number; log: (line: string) => void },
) {
  const call = <T>(procedure: string, body: unknown) => rpc<T>(server, headers, procedure, body);
  const before = await call<SecondfirePilot>("pilot/get", { botId });
  if (!before.admitted || !before.ownComputer)
    throw new Error("Pilot needs an installation that offers it and a bot with its own computer.");
  // Who receives the screen is for the person to accept in the settings, never for this command.
  if (before.receivers.some(({ told }) => !told))
    throw new Error("Turn Pilot on once in the bot's settings and accept who receives the screen.");
  // Off and on again asks for them each time: only those already accepted, never a new one.
  const receivers = before.receivers.map(({ key }) => key);
  const pilot = (on: boolean) => call("pilot/set", { botId, on, ...(on && { receivers }) });
  await pollUntil(
    async () => (await call<ThreadSnapshot>("threads/get", { botId })).run === null || undefined,
    {
      timeoutMs: 60_000,
      intervalMs: LOOK_EVERY_MS,
      onTimeout: () => {
        throw new Error("The bot is busy: try again when it has finished.");
      },
    },
  );
  const site = await openSite(place);
  const interrupted = () => void site.close().finally(() => process.exit(1));
  process.once("SIGINT", interrupted).once("SIGTERM", interrupted);
  const done: Measured[] = [];
  try {
    for (const job of plan(rounds)) {
      await pilot(job.way === "pilot");
      const one = await work(job);
      done.push(one);
      const { calls, cards, workMs } = one;
      log(
        `${job.id.padEnd(20)} ${(workMs / 1000).toFixed(1)}s ${calls} calls ${cards} questions ${one.wrong.join("; ") || "ok"}`,
      );
    }
  } finally {
    await pilot(before.on).catch((error) => log(String(error)));
    await site.close();
  }
  return done;

  async function work(job: Job): Promise<Measured> {
    const text = request(job, site.url);
    const { runId } = await call<{ runId: string }>("threads/send", { botId, text });
    let waitMs = 0;
    const cards = new Set<string>();
    const refused: string[] = [];
    const settled = await pollUntil(
      async () => {
        const { messages, run } = await call<ThreadSnapshot>("threads/get", { botId });
        const own = messages.filter((message) => message.runId === runId);
        if (run?.id === runId && run.status === "waiting_input") {
          const seen = performance.now();
          const waiting = own.flatMap(({ id, blocks }) =>
            blocks.flatMap((block) =>
              block.kind === "ask" && block.status === "pending" && !cards.has(id)
                ? [{ id, card: block }]
                : [],
            ),
          );
          for (const { id, card } of waiting) {
            cards.add(id);
            const yes = expected(card, place.address) && cards.size <= MAX_CARDS;
            if (!yes) refused.push(`refused: ${card.text}`);
            await call("threads/answer", {
              botId,
              runId,
              messageId: id,
              ...(card.approvalEffectId && { approvalEffectId: card.approvalEffectId }),
              answer: yes ? "allow" : "deny",
            });
            waitMs += performance.now() - seen + LOOK_EVERY_MS / 2;
          }
          return;
        }
        if (run?.id === runId && run.status === "waiting_takeover")
          await call("threads/stop", { botId });
        // The chat drops a finished run: the list of the latest ones still tells how it went.
        const { runs } = await call<RunsListOutput>("runs/list", { filter: "recent" });
        const ended = runs.find((one) => one.runId === runId);
        return ended && { ended, own };
      },
      { timeoutMs: JOB_LIMIT_MS, intervalMs: LOOK_EVERY_MS, onTimeout: () => undefined },
    );
    if (!settled) {
      await call("threads/stop", { botId });
      const tokens = { input: 0, cached: 0, output: 0 };
      const lost = [...refused, "not finished in time"];
      return {
        ...job,
        runId,
        wrong: lost,
        workMs: JOB_LIMIT_MS,
        waitMs,
        cards: cards.size,
        calls: 0,
        tokens,
      };
    }
    const { ended, own } = settled;
    const answer = own
      .filter(({ role }) => role === "bot")
      .flatMap(({ blocks }) =>
        blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])),
      )
      .join("\n");
    const spent = (await call<UsageRecord[]>("usage/list", {})).filter(
      (record) => record.runId === runId,
    );
    const sum = (key: "inputTokens" | "outputTokens" | "cacheReadTokens") =>
      spent.reduce((total, record) => total + (record[key] ?? 0), 0);
    // The server's own clock, so that the way there and back is not counted.
    const total = Date.parse(ended.updatedAt) - Date.parse(own[0]!.createdAt);
    return {
      ...job,
      runId,
      wrong: [
        ...(ended.status === "completed" ? [] : [ended.status]),
        ...refused,
        ...wrong(job, await site.state(job.id), answer),
      ],
      workMs: Math.round(total - waitMs),
      waitMs: Math.round(waitMs),
      cards: cards.size,
      calls: spent.length,
      tokens: {
        input: sum("inputTokens"),
        cached: sum("cacheReadTokens"),
        output: sum("outputTokens"),
      },
      ...(spent[0] && { model: spent[0].model }),
    };
  }
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** Every job, then the middle of each kind. Nothing is left out. */
export function report(title: string, done: Measured[], more: string[] = []) {
  const seconds = (ms: number) => (ms / 1000).toFixed(1);
  const kinds = [...new Set(done.map(({ kind }) => kind))];
  const row = (cells: Array<string | number>) => `| ${cells.join(" | ")} |`;
  const summary = (["classic", "pilot"] as const).flatMap((way) =>
    kinds.map((kind) => {
      const jobs = done.filter((job) => job.way === way && job.kind === kind);
      const right = jobs.filter((job) => !job.wrong.length);
      return row([
        kind,
        way,
        `${right.length}/${jobs.length}`,
        right.length ? seconds(middle(right.map(({ workMs }) => workMs))) : "-",
        middle(jobs.map(({ calls }) => calls)),
        middle(jobs.map(({ tokens }) => tokens.input + tokens.cached + tokens.output)),
      ]);
    }),
  );
  return [
    `# ${title}`,
    "",
    `Model: ${[...new Set(done.map(({ model }) => model))].join(", ")}. ${done.length} jobs, one at a time, in this order. Work time leaves out the time a question waited. With this few jobs only a large difference means anything.`,
    "",
    row(["Job", "Work s", "Waiting s", "Questions", "Calls", "Tokens in / cached / out", "Result"]),
    row(Array(7).fill("---")),
    ...done.map((job) =>
      row([
        job.id,
        seconds(job.workMs),
        seconds(job.waitMs),
        job.cards,
        job.calls,
        `${job.tokens.input} / ${job.tokens.cached} / ${job.tokens.output}`,
        job.wrong.join("; ").replaceAll("|", "/") || "right",
      ]),
    ),
    "",
    row(["Kind", "Way", "Right", "Middle work s", "Middle calls", "Middle tokens"]),
    row(Array(6).fill("---")),
    ...summary,
    ...more,
    "",
  ].join("\n");
}
