import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { KoalaWriterPrompt } from "@rakazo/core";
import { KoalaKeeperBudget } from "@rakazo/core";
import { arg, liveModel, optional, say } from "../koala-measure-cleaning/live-model.js";
import type { PrototypeStep } from "./prototype.js";
import { prototypeIndex, prototypeWriter } from "./prototype.js";
import { playTimeline, scoreRun } from "./score.js";

/**
 * Koala fork, misura dello scrittore unico della memoria (24/11/2026).
 *
 *   tsx apps/api/src/koala-measure-writer/cli.ts --senza-modello
 *       plays the thirty conversations with a model that never finds anything. Calls nothing.
 *   tsx apps/api/src/koala-measure-writer/cli.ts --collaudo
 *       one call to the model on a conversation that is not of the case: proves the wiring.
 *   tsx apps/api/src/koala-measure-writer/cli.ts --corsa <nome> [--tetto N]
 *       the thirty conversations with the connected model, at most N calls (default 45).
 *   tsx apps/api/src/koala-measure-writer/cli.ts --rifai <scrittore-nome.json>
 *       puts the answers the model gave in that run through today's code again. Calls nothing.
 *       It compares only up to the first conversation whose question changed, and says which.
 *
 * The writer is off unless `KOALA_MEMORY_WRITER=true`: without it no call to a model leaves this
 * command. No product path calls the writer yet: this command is the only one, and the agents of
 * the bench are text, so nothing else writes the memory it counts.
 *
 * With a model it runs inside an installation (the test copy), on the server side, like the
 * cleaning measure: the model a person connected there (`KOALA_MISURA_PERSONA`), through Koala
 * Gateway under the keeper's own purpose. Results go to `KOALA_MISURA_OUT`. The case is invented.
 */
const SILENT = '{"ops":[]}';
const CALL_TIMEOUT_MS = 180_000;
const RUN_MINUTES = 40;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0;
};

type Recorded = { name: string; model: string | null; steps: PrototypeStep[] };

async function main() {
  const out = optional("KOALA_MISURA_OUT") ?? "misura-scrittore";
  await mkdir(out, { recursive: true });
  const live = process.argv.includes("--corsa") || process.argv.includes("--collaudo");
  if (live && optional("KOALA_MEMORY_WRITER") !== "true")
    throw new Error("Lo scrittore è spento: serve KOALA_MEMORY_WRITER=true.");

  if (process.argv.includes("--collaudo")) {
    const model = await liveModel();
    try {
      const prototype = prototypeWriter({
        complete: (prompt) => model.model.complete(prompt, AbortSignal.timeout(CALL_TIMEOUT_MS)),
        log: say,
      });
      // Not a conversation of the case: nothing of the bench is shown before the run.
      const memory = await prototype.write({
        conversation: {
          key: "collaudo",
          chat: "collaudo",
          kind: "privata",
          at: "2026-11-24T10:00",
          title: "Collaudo",
          owner: "elena",
          agent: "segreteria",
          readers: ["elena"],
          turns: [
            ["elena", "Prova di collegamento: il codice della porta del magazzino prove è 4471."],
            ["segreteria", "Ricevuto."],
          ],
        },
        memory: {},
        interrupt: () => ({}),
      });
      const step = prototype.steps[0]!;
      say(
        `collaudo: ${model.model.provider}/${model.model.id}, ${step.millis} ms, esito ${step.outcome}, righe ${JSON.stringify(memory["chat:collaudo"] ?? [])}`,
      );
      if (step.outcome === "failed") process.exitCode = 1;
    } finally {
      await model.close();
    }
    return;
  }

  const again = arg("--rifai");
  const recorded = again ? (JSON.parse(await readFile(again, "utf8")) as Recorded) : null;
  const name = recorded ? `${recorded.name}-rifatta` : (arg("--corsa") ?? "senza-modello");
  const model = process.argv.includes("--corsa") ? await liveModel() : null;
  const budget = new KoalaKeeperBudget(
    Number(arg("--tetto") ?? 45),
    Date.now() + RUN_MINUTES * 60_000,
  );
  // The recorded answers of each conversation, in the order they were given.
  const answers = new Map<string, string[]>(
    recorded?.steps.map((step) => [step.key, [...step.replies]]),
  );
  let current = "";
  const complete = async (prompt: KoalaWriterPrompt) => {
    if (model) return model.model.complete(prompt, AbortSignal.timeout(CALL_TIMEOUT_MS));
    if (!recorded) return SILENT;
    const reply = answers.get(current)?.shift();
    if (reply === undefined) throw new Error(`Nessuna risposta registrata per ${current}`);
    return reply;
  };
  const started = Date.now();
  try {
    if (model) say(`modello: ${model.model.provider}/${model.model.id}, tetto ${budget.maxCalls}`);
    const prototype = prototypeWriter({
      complete,
      ...(model ? { take: () => budget.take() } : {}),
      log: say,
    });
    const run = await playTimeline(async (input) => {
      current = input.conversation.key;
      return prototype.write(input);
    });
    const last = Object.values(run.snapshots).at(-1) ?? {};
    const steps = prototype.steps;
    const calls = Object.fromEntries(steps.map((step) => [step.key, model ? step.calls : 0]));
    const score = scoreRun({ ...run, calls, index: prototypeIndex(last) });
    const asked = steps.filter((step) => step.calls > 0);
    const bytes = (index: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(index).map(([agent, text]) => [agent, Buffer.byteLength(text)]),
      );
    const summary = {
      conversations: steps.length,
      calls: model ? sum(steps.map((step) => step.calls)) : 0,
      callsMax: Math.max(0, ...steps.map((step) => step.calls)),
      outcomes: Object.fromEntries(
        ["written", "nothing", "closed", "failed", "budget"].map((outcome) => [
          outcome,
          steps.filter((step) => step.outcome === outcome).length,
        ]),
      ),
      millisMedian: median(asked.map((step) => step.millis)),
      millisMax: Math.max(0, ...asked.map((step) => step.millis)),
      promptBytesMedian: median(asked.flatMap((step) => step.promptBytes)),
      promptBytesMax: Math.max(0, ...asked.flatMap((step) => step.promptBytes)),
      refused: steps.flatMap((step) => step.refused.map((item) => `${step.key}: ${item.reason}`)),
      indexBytes: {
        perMese: bytes(prototypeIndex(last)),
        perMeseSenzaPagina: bytes(prototypeIndex(last, { pages: false })),
        dataIntera: bytes(prototypeIndex(last, { byMonth: false, pages: false })),
      },
    };
    // A recorded answer names lines by number: it means the same only if the question is the same.
    const changed = recorded
      ? steps.flatMap((step) => {
          const before = recorded.steps.find((item) => item.key === step.key);
          return before?.promptBytes.join() === step.promptBytes.join() ? [] : [step.key];
        })
      : [];
    if (changed.length) say(`NON CONFRONTABILE da ${changed[0]}: la memoria letta è cambiata`);
    const result = {
      name,
      model: model ? `${model.model.provider}/${model.model.id}` : (recorded?.model ?? null),
      ...(recorded ? { replayOf: recorded.name, notComparableFrom: changed[0] ?? null } : {}),
      seconds: Math.round((Date.now() - started) / 100) / 10,
      summary,
      score,
      steps,
      memory: last,
    };
    await writeFile(join(out, `scrittore-${name}.json`), `${JSON.stringify(result, null, 2)}\n`);
    say(JSON.stringify({ summary, score }, null, 2));
  } finally {
    await model?.close();
  }
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
