import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contentKeyProviderFromEnv, unwrapEnvFromKeyManager } from "@rakazo/adapters";
import type { KoalaWriterPrompt } from "@rakazo/core";
import { KoalaKeeperBudget } from "@rakazo/core";
import { createDb } from "@rakazo/db";
import { arg, liveModel, need, optional, say } from "../koala-measure-cleaning/live-model.js";
import { EXPECTED_STEPS, WRITER_EVENTS } from "./expected.js";
import type { ProductStep } from "./product.js";
import { loadBlindCase, playProduct, removeWriterSpace, seedWriterSpace } from "./product.js";
import type { PrototypeStep } from "./prototype.js";
import { prototypeIndex, prototypeWriter } from "./prototype.js";
import { playTimeline, scoreCompleteLines, scoreRun, WRITER_OUT_OF_INDEX } from "./score.js";

/**
 * Koala fork, misura dello scrittore unico della memoria (24/11/2026).
 *
 *   tsx apps/api/src/koala-measure-writer/cli.ts --senza-modello
 *       plays the thirty conversations with a model that never finds anything. Calls nothing.
 *   tsx apps/api/src/koala-measure-writer/cli.ts --collaudo
 *       one call to the model on a conversation that is not of the case: proves the wiring.
 *   tsx apps/api/src/koala-measure-writer/cli.ts --corsa <nome> [--tetto N]
 *       the thirty conversations with the connected model, at most N calls (default 45).
 *   tsx apps/api/src/koala-measure-writer/cli.ts --prodotto <nome> [--tetto N] [--finto]
 *       the thirty conversations inside the product: a real space of this database, the
 *       product's own queue, silence, restart and pass. `--finto` calls no model. With
 *       `KOALA_MISURA_CIECHE=<folder>` it goes on with the conversations of that folder, once;
 *       several folders («a:b») are played in that order, each on top of the one before.
 *   tsx apps/api/src/koala-measure-writer/cli.ts --prodotto <nome> --risposte <prodotto-x.json>
 *       the same, with the answers the model gave in that run, in their order. Calls nothing.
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

/** The bench inside the product: a real space of this database, the product's queue and pass. */
async function product(out: string) {
  const name = arg("--prodotto") as string;
  const recorded = arg("--risposte");
  // The answers of an earlier run, in the order they were given: the retried passes first.
  const again = recorded
    ? (
        JSON.parse(await readFile(recorded, "utf8")) as {
          steps: Array<{ replies: string[]; retryReplies?: string[] }>;
        }
      ).steps.flatMap((step) => [...(step.retryReplies ?? []), ...step.replies])
    : null;
  const fake = process.argv.includes("--finto") || Boolean(again);
  if (!fake && optional("KOALA_MEMORY_WRITER") !== "true")
    throw new Error("Lo scrittore è spento: serve KOALA_MEMORY_WRITER=true.");
  await unwrapEnvFromKeyManager();
  const db = createDb(need("DATABASE_URL"), { keyProvider: contentKeyProviderFromEnv() });
  const live = fake ? null : await liveModel();
  const budget = new KoalaKeeperBudget(
    Number(arg("--tetto") ?? 45),
    Date.now() + RUN_MINUTES * 60_000,
  );
  const complete = async (prompt: KoalaWriterPrompt, signal: AbortSignal) => {
    if (again) return again.shift() ?? SILENT;
    if (!live) return SILENT;
    if (!budget.take()) throw new Error("Tetto di chiamate raggiunto");
    return live.model.complete(prompt, signal);
  };
  const model = live ? { provider: live.model.provider, id: live.model.id } : undefined;
  const started = Date.now();
  const space = await seedWriterSpace(db.prisma, name);
  try {
    if (live) say(`modello: ${live.model.provider}/${live.model.id}, tetto ${budget.maxCalls}`);
    const run = await playProduct(db.prisma, space, WRITER_EVENTS, {
      complete,
      ...(model ? { model } : {}),
      log: say,
    });
    const asked = run.steps.filter((step) => step.calls > 0);
    const perStep = (steps: ProductStep[], field: "calls" | "millis") =>
      Object.fromEntries(steps.map((step) => [step.key, step[field]]));
    const score = scoreRun({
      snapshots: run.snapshots,
      index: run.index,
      calls: perStep(run.steps, "calls"),
      millis: perStep(run.steps, "millis"),
    });
    const summary = {
      conversations: run.steps.length,
      calls: sum(run.steps.map((step) => step.calls)),
      outcomes: Object.fromEntries(
        [...new Set(run.steps.map((step) => step.outcome))].map((outcome) => [
          outcome,
          run.steps.filter((step) => step.outcome === outcome).length,
        ]),
      ),
      millisMedian: median(asked.map((step) => step.millis)),
      millisMax: Math.max(0, ...asked.map((step) => step.millis)),
      silence: run.silence,
      restarts: run.restarts,
      together: run.together,
      others: run.others,
      indexBytes: Object.fromEntries(
        Object.entries(run.index).map(([agent, text]) => [agent, Buffer.byteLength(text)]),
      ),
    };
    // Conversations the writer's author has never seen, on top of this run's final state: one
    // folder, or several («a:b») played in that order, each on top of the one before.
    const folders = (optional("KOALA_MISURA_CIECHE") ?? "").split(":").filter(Boolean);
    const blind: unknown[] = [];
    const played = {
      steps: [...EXPECTED_STEPS],
      events: [...WRITER_EVENTS],
      outOfIndex: [...WRITER_OUT_OF_INDEX],
      snapshots: { ...run.snapshots },
      runSteps: [...run.steps],
    };
    for (const [at, folder] of folders.entries()) {
      const cieche = await loadBlindCase(folder);
      const more = await playProduct(db.prisma, space, cieche.events, {
        complete,
        ...(model ? { model } : {}),
        log: say,
      });
      played.steps.push(...cieche.steps);
      played.events.push(...cieche.events);
      played.outOfIndex.push(...cieche.outOfIndex);
      Object.assign(played.snapshots, more.snapshots);
      played.runSteps.push(...more.steps);
      const all = scoreRun(
        {
          snapshots: played.snapshots,
          index: more.index,
          calls: perStep(played.runSteps, "calls"),
          millis: perStep(played.runSteps, "millis"),
        },
        {
          steps: played.steps,
          events: played.events,
          questions: cieche.questions,
          outOfIndex: played.outOfIndex,
        },
      );
      const keys = new Set(cieche.steps.map((step) => step.after));
      const part = Object.entries(all.byStep).filter(([key]) => keys.has(key));
      blind.push({
        series: at + 1,
        conversations: more.steps.length,
        calls: sum(more.steps.map((step) => step.calls)),
        others: more.others,
        facts: {
          expected: sum(part.map(([, step]) => step.facts)),
          taken: sum(part.map(([, step]) => step.taken)),
          missed: part.flatMap(([, step]) => step.missed),
        },
        // Of the missed ones, the facts split between two lines of the same pass.
        split: all.split.filter((id) => part.some(([, step]) => step.missed.includes(id))),
        // The words the series wants together on one line; not measured when it gives none, or
        // gives them in a form this command was not told.
        completeLines:
          cieche.completeLines === null
            ? "nessuna"
            : cieche.completeLines === "illeggibile"
              ? "non misurato"
              : scoreCompleteLines(played.snapshots, cieche.completeLines),
        superseded: {
          expected: sum(part.map(([, step]) => step.superseded)),
          handled: sum(part.map(([, step]) => step.handled)),
        },
        leaks: all.leaks.filter((leak) => keys.has(leak.after)),
        wrongWrites: all.wrongWrites.filter((item) => keys.has(item.after)),
        manualBroken: all.manual.broken,
        questions: all.questions,
        closedQuestions: all.closedQuestions,
        outOfIndex: all.outOfIndex,
        unknownDeposits: all.unknownDeposits,
        whole: all,
        steps: more.steps,
        memory: Object.values(more.snapshots).at(-1) ?? {},
      });
    }
    const result = {
      name,
      model: live ? `${live.model.provider}/${live.model.id}` : null,
      ...(recorded ? { answersOf: recorded } : {}),
      seconds: Math.round((Date.now() - started) / 100) / 10,
      summary,
      score,
      steps: run.steps,
      memory: Object.values(run.snapshots).at(-1) ?? {},
      ...(blind.length ? { cieche: blind } : {}),
    };
    await writeFile(join(out, `prodotto-${name}.json`), `${JSON.stringify(result, null, 2)}\n`);
    // The blind part is written to the file only: its numbers are read there, after the run.
    say(
      JSON.stringify({ summary, score, ...(blind.length ? { cieche: "nel file" } : {}) }, null, 2),
    );
  } finally {
    await removeWriterSpace(db.prisma, space).catch((error) =>
      say(`ATTENZIONE: spazio di misura non tolto (${space.spaceId}): ${String(error)}`),
    );
    await live?.close();
    await db.prisma.$disconnect();
    await db.pool.end();
  }
}

async function main() {
  const out = optional("KOALA_MISURA_OUT") ?? "misura-scrittore";
  await mkdir(out, { recursive: true });
  if (process.argv.includes("--prodotto")) return product(out);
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
        dataIntera: bytes(prototypeIndex(last, { byMonth: false })),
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
