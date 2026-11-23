import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { AgentRunRequest, ConnectorTool } from "@rakazo/adapter-kit";
import {
  contentKeyProviderFromEnv,
  createSecretStore,
  koalaGateway,
  PiAgentRuntime,
  unwrapEnvFromKeyManager,
} from "@rakazo/adapters";
import { createDb } from "@rakazo/db";
import type { ExecutorDeps } from "../../../../packages/adapters/src/runs/executor/executor-deps.js";
import { resolveRunModel } from "../../../../packages/adapters/src/runs/turn/run-model.js";
import { measureMemoryTool } from "./agent.js";
import type { MeasureUnit } from "./corpus.js";
import { readMeasureCorpus } from "./corpus.js";
import { runMeasureArm } from "./engine.js";
import {
  measureFingerprintCoherence,
  measureFingerprints,
  measureLocalFingerprintModel,
} from "./fingerprints.js";
import { MEASURE_CHOICES, MEASURE_MODELS } from "./part2.js";
import type { MeasureQuestion } from "./questions/index.js";
import { measureQuestions } from "./questions/index.js";
import { measureFirstRank } from "./score.js";
import {
  measureIndex,
  measureKeywordSearch,
  measureMeaningSearch,
  measureWeightedFusion,
} from "./search.js";
import { seedMeasureCase } from "./seed.js";

/**
 * Koala fork, misura della memoria: the arm «agente che cerca» with a real model.
 *
 *   tsx apps/api/src/koala-measure/agent-live.ts --corsa prova|aperte|tenute-fuori
 *       [--limite N]            fewer questions of that run
 *   tsx apps/api/src/koala-measure/agent-live.ts --collaudo
 *       one call to the model with a question that is not of the case: proves the wiring
 *   tsx apps/api/src/koala-measure/agent-live.ts --conto
 *       counts again from the saved answers, without calling anything
 *
 * It runs inside an installation (the test copy), on the server side: the product's own
 * runtime (Pi), the model a person connected there (`KOALA_MISURA_PERSONA`, her email), her
 * credential read from the installation's secret store. It never signs in as her and never
 * reads a session. The turns are recorded by the Koala Gateway as hers.
 *
 * The agent has two tools over the invented case and nothing else: one search over every
 * deposit (words and meaning together, multilingual-e5-base, the choices of part 2) and the
 * opening of one place. It may answer only with places it opened; otherwise it says «non ne
 * abbiamo parlato».
 *
 * Everything below marked FIXED was chosen and committed before the first question of the
 * case was asked to a model: the questions, the caps and how an answer is counted.
 */

// FIXED: the caps. A question has seven uses of a tool at most, then the answer: eight model
// responses at most. No more than 80 questions are ever asked to the model, trial runs and
// kept-apart ones included.
export const LIVE_STEPS = 8;
export const LIVE_QUESTIONS = 80;
// FIXED: what one question is expected to cost at most, summed over its steps. A trial run
// whose mean is over twice any of these stops the work.
export const LIVE_EXPECTED = { requests: 8, inputTokens: 40_000, outputTokens: 2_000 };
// FIXED: what a search gives back: the first ten places, with their first 160 characters.
export const LIVE_HITS = 10;
/** Around an opened chat message: the two before and the two after, cut short. */
const NEIGHBOURS = 2;
const NEIGHBOUR_TEXT = 240;

// FIXED: the questions. Only «parole diverse», «senza risposta» and «tempo». Per type, in
// the order of their ids: the first ones that are not kept apart are the measure, the last
// ones that are not kept apart are the trial run (they never enter the count), every one
// kept apart is asked once, at the end. 42 + 5 + 28 = 75: five are left for a broken run.
export const LIVE_TYPES = ["diversa", "senza", "tempo"] as const;
type LiveType = (typeof LIVE_TYPES)[number];
const LIVE_OPEN: Record<LiveType, number> = { diversa: 18, senza: 12, tempo: 12 };
const LIVE_TRIAL: Record<LiveType, number> = { diversa: 2, senza: 2, tempo: 1 };
export type LiveRun = "prova" | "aperte" | "tenute-fuori";

export function liveQuestions(all: readonly MeasureQuestion[], run: LiveRun): MeasureQuestion[] {
  return LIVE_TYPES.flatMap((type) => {
    const of = (holdout: boolean) =>
      all
        .filter((question) => question.type === type && question.holdout === holdout)
        .sort((a, b) => a.id.localeCompare(b.id));
    if (run === "tenute-fuori") return of(true);
    const open = of(false);
    return run === "aperte" ? open.slice(0, LIVE_OPEN[type]) : open.slice(-LIVE_TRIAL[type]);
  });
}

export const LIVE_INSTRUCTIONS = `Sei l'agente che cerca nella memoria di un'azienda, la Valdifiore Raccordi. Rispondi a una domanda della titolare usando solo quello che trovi nella memoria.

Hai due strumenti:
- cerca_memoria: cerca in tutta la memoria (chat, fogli, appunti degli agenti, pratica) e ti dà i primi posti trovati, ognuno con la sua «fonte», il giorno e le prime parole.
- apri_fonte: apre per intero un posto trovato. Per un messaggio di chat mostra anche le prime parole dei messaggi vicini, con la loro fonte.

Regole:
- Chi chiede può usare parole diverse da quelle della fonte: se una ricerca non basta, riprova con sinonimi o con parole più precise.
- Puoi rispondere solo con quello che hai letto in una fonte che hai aperto con apri_fonte. Una fonte non aperta non vale.
- Se nel tempo ci sono più valori, vale il più recente: guarda il giorno e dillo.
- Hai pochi passi: al massimo ${LIVE_STEPS} in tutto. Non aprire fonti che non servono.
- Se dopo aver cercato davvero non trovi niente che risponda, la risposta è esattamente: «Non ne abbiamo parlato.»

La risposta finale è breve, in italiano, e finisce con una riga che comincia con «FONTI:» seguita dalle fonti aperte che la dimostrano, copiate identiche, separate da punto e virgola. Se non ne abbiamo parlato, la riga è «FONTI: nessuna».`;

export const LIVE_TOOLS: ConnectorTool[] = [
  {
    name: "cerca_memoria",
    description:
      "Cerca in tutta la memoria dell'azienda (chat, fogli, appunti, pratica) per parole e per significato. Dà i primi posti trovati: fonte, deposito, giorno, prime parole.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        domanda: { type: "string", description: "Le parole da cercare." },
        deposito: {
          type: "string",
          enum: ["chat", "foglio", "appunti", "pratica"],
          description: "Facoltativo: cerca in un solo deposito.",
        },
        dal: { type: "string", description: "Facoltativo: solo dal giorno, come 2026-10-01." },
        al: { type: "string", description: "Facoltativo: solo fino al giorno, come 2026-10-31." },
      },
      required: ["domanda"],
      additionalProperties: false,
    },
  },
  {
    name: "apri_fonte",
    description:
      "Apre per intero un posto trovato con cerca_memoria. «fonte» è il valore ricevuto, copiato identico.",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: { fonte: { type: "string" } },
      required: ["fonte"],
      additionalProperties: false,
    },
  },
];

/** What one question left behind: enough to count again without calling the model. */
export type LiveEntry = {
  run: LiveRun;
  id: string;
  type: string;
  holdout: boolean;
  question: string;
  answer: string;
  /** Opened places the answer names, in the order it names them. */
  cited: string[];
  opened: string[];
  searches: string[];
  /** Model responses, and the tokens summed over them. */
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  reasoningTokens: number;
  ms: number;
  /** The question ended because the steps ran out. */
  outOfSteps: boolean;
  error?: string;
  model: string;
};

const text = (value: unknown) => (typeof value === "string" ? value : "");
const day = (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? text(value) : undefined);

/** The two tools, over the single search point. */
export function liveToolbox(
  units: ReadonlyMap<string, MeasureUnit>,
  tool: ReturnType<typeof measureMemoryTool>,
) {
  const order = (key: string) => Number(/\|m(\d+)$/.exec(key)?.[1] ?? Number.NaN);
  const chats = new Map<string, string[]>();
  for (const unit of units.values()) {
    if (unit.deposit !== "chat" || Number.isNaN(order(unit.key))) continue;
    const list = chats.get(unit.ref.source) ?? [];
    list.push(unit.key);
    chats.set(unit.ref.source, list);
  }
  for (const list of chats.values()) list.sort((a, b) => order(a) - order(b));
  return {
    cerca: async (args: Record<string, unknown>) => {
      const deposit = text(args.deposito);
      const hits = await tool.cerca({
        domanda: text(args.domanda),
        ...(["chat", "foglio", "appunti", "pratica"].includes(deposit)
          ? { deposito: deposit as MeasureUnit["deposit"] }
          : {}),
        ...(day(args.dal) ? { dal: day(args.dal) } : {}),
        ...(day(args.al) ? { al: day(args.al) } : {}),
      });
      return { trovati: hits.slice(0, LIVE_HITS) };
    },
    apri: async (args: Record<string, unknown>) => {
      const key = text(args.fonte).trim();
      const opened = await tool.apri(key);
      if (!opened) return { errore: "Fonte sconosciuta: copia il valore di «fonte» identico." };
      const unit = units.get(key)!;
      const chat = unit.deposit === "chat" ? chats.get(unit.ref.source) : undefined;
      const at = chat?.indexOf(key) ?? -1;
      const near = (from: number, to: number) =>
        (chat ?? []).slice(Math.max(0, from), Math.max(0, to)).map((other) => {
          const neighbour = units.get(other)!;
          return {
            fonte: other,
            giorno: neighbour.day,
            inizio: neighbour.text.slice(0, NEIGHBOUR_TEXT),
          };
        });
      return {
        ...opened,
        ...(at >= 0
          ? {
              messaggi_prima: near(at - NEIGHBOURS, at),
              messaggi_dopo: near(at + 1, at + 1 + NEIGHBOURS),
            }
          : {}),
      };
    },
  };
}

// FIXED: how an answer is read. The places it cites are the opened places whose key the final
// answer contains, in the order they appear. It abstains when it cites none.
export function liveCited(answer: string, opened: readonly string[]): string[] {
  return opened
    .map((key) => ({ key, at: answer.indexOf(key) }))
    .filter((found) => found.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((found) => found.key);
}

const keyOf = (ref: { source: string; version: number; locator: string }) =>
  `${ref.source}|${ref.version}|${ref.locator}`;
const sourceOf = (key: string) => key.split("|")[0]!;
const share = (count: number, total: number) => (total ? count / total : 0);
function percentile(values: readonly number[], fraction: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)]!;
}

// FIXED: the count, per question.
// - right source: one of the cited places is one of the expected places;
// - right place or its chat, sheet, document: a cited place has the source of an expected one;
// - right answer: with an answer, it contains every expected word (case does not count);
//   without an answer, it abstains;
// - rightly silent / wrongly silent: it cites nothing, on a question without / with an answer;
// - superseded used as current: it cites a place that says an older value and no right place;
// - superseded also cited: it cites one, whatever else it cites.
export function liveScore(questions: readonly MeasureQuestion[], entries: readonly LiveEntry[]) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const group = (asked: readonly MeasureQuestion[]) => {
    const rows = asked.flatMap((question) => {
      const entry = byId.get(question.id);
      return entry ? [{ question, entry }] : [];
    });
    const answerable = rows.filter((row) => row.question.type !== "senza");
    const none = rows.filter((row) => row.question.type === "senza");
    const expected = (row: (typeof rows)[number]) => row.question.expected.citations.map(keyOf);
    const old = (row: (typeof rows)[number]) => row.question.expected.superseded.map(keyOf);
    const rightSource = (row: (typeof rows)[number]) =>
      row.entry.cited.some((key) => expected(row).includes(key));
    const count = (list: typeof rows, test: (row: (typeof rows)[number]) => boolean) =>
      list.filter(test).length;
    const sum = (pick: (entry: LiveEntry) => number) =>
      rows.reduce((total, row) => total + pick(row.entry), 0);
    return {
      domande: rows.length,
      conRisposta: answerable.length,
      senzaRisposta: none.length,
      fonteGiusta: share(count(answerable, rightSource), answerable.length),
      fonteGiustaOStessaChat: share(
        count(answerable, (row) =>
          row.entry.cited.some((key) => expected(row).map(sourceOf).includes(sourceOf(key))),
        ),
        answerable.length,
      ),
      rispostaGiusta: share(
        count(answerable, (row) =>
          row.question.expected.answerIncludes.every((word) =>
            row.entry.answer.toLowerCase().includes(word.toLowerCase()),
          ),
        ),
        answerable.length,
      ),
      zittoPerErrore: share(
        count(answerable, (row) => !row.entry.cited.length),
        answerable.length,
      ),
      zittoGiusto: share(
        count(none, (row) => !row.entry.cited.length),
        none.length,
      ),
      superataComeAttuale: count(
        answerable,
        (row) => row.entry.cited.some((key) => old(row).includes(key)) && !rightSource(row),
      ),
      superataAncheCitata: count(answerable, (row) =>
        row.entry.cited.some((key) => old(row).includes(key)),
      ),
      finitiIPassi: count(rows, (row) => row.entry.outOfSteps),
      errori: count(rows, (row) => Boolean(row.entry.error)),
      perDomanda: {
        richieste: share(
          sum((entry) => entry.requests),
          rows.length,
        ),
        tokenInIngresso: Math.round(
          share(
            sum((entry) => entry.inputTokens),
            rows.length,
          ),
        ),
        tokenDallaCache: Math.round(
          share(
            sum((entry) => entry.cacheReadTokens),
            rows.length,
          ),
        ),
        tokenInUscita: Math.round(
          share(
            sum((entry) => entry.outputTokens),
            rows.length,
          ),
        ),
        secondiMeta:
          Math.round(
            percentile(
              rows.map((row) => row.entry.ms),
              0.5,
            ) / 100,
          ) / 10,
        secondi95:
          Math.round(
            percentile(
              rows.map((row) => row.entry.ms),
              0.95,
            ) / 100,
          ) / 10,
      },
    };
  };
  return {
    tutte: group(questions),
    perTipo: Object.fromEntries(
      LIVE_TYPES.map((type) => [type, group(questions.filter((q) => q.type === type))]),
    ),
  };
}

const say = (line: string) => process.stdout.write(`${line}\n`);
const flag = (name: string) => process.argv.includes(name);
const option = (name: string) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Manca ${name}.`);
  return value;
};
const lines = async <Row>(file: string): Promise<Row[]> =>
  (await readFile(file, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Row);

/** The places of the case, read back from the installation's database once, then from a file. */
async function corpus(directory: string): Promise<MeasureUnit[]> {
  const file = join(directory, "posti-del-caso.json");
  const saved = await readFile(file, "utf8").catch(() => "");
  if (saved) return JSON.parse(saved) as MeasureUnit[];
  const label = `agente-${randomUUID().slice(0, 8)}`;
  say(`agente: carico il caso (${label}) e lo rileggo`);
  const db = createDb(need("DATABASE_URL"), { encryptContent: false });
  try {
    const seed = await seedMeasureCase(db.prisma, label);
    const units = await readMeasureCorpus(db.prisma, seed);
    await rm(seed.sheetsDirectory, { recursive: true, force: true });
    await writeFile(file, JSON.stringify(units));
    return units;
  } finally {
    await db.prisma.$disconnect();
    await db.pool.end();
  }
}

/** The product's runtime and the model the person connected, resolved on the server side. */
async function liveModel() {
  const email = need("KOALA_MISURA_PERSONA").trim().toLowerCase();
  await unwrapEnvFromKeyManager();
  // The owner of the database: this command is the operator's, like the product's own CLIs.
  const db = createDb(need("DATABASE_MIGRATION_URL"), { keyProvider: contentKeyProviderFromEnv() });
  const user = await db.prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error(`Nessun account ${email} in questa installazione.`);
  const member = await db.pool.query<{ spaceId: string }>(
    'select "spaceId" from space_members where "userId" = $1 order by "createdAt" limit 1',
    [user.id],
  );
  const spaceId = member.rows[0]?.spaceId;
  if (!spaceId) throw new Error(`${email} non ha uno spazio.`);
  const runtime = new PiAgentRuntime({ gateway: koalaGateway(db.prisma) });
  const secretStore = createSecretStore(need("ENCRYPTION_KEY"));
  const scope = { userId: user.id, spaceId };
  // The model her own chats would use now, on her own connection: the product's resolution.
  const model = await resolveRunModel(
    { prisma: db.prisma, secretStore, runtime, secrets: [] } as unknown as ExecutorDeps,
    scope,
  );
  return {
    runtime,
    model,
    scope,
    close: async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    },
  };
}

type Live = Awaited<ReturnType<typeof liveModel>>;

/** One question: one turn of the runtime, with the two tools, stopped at the last step. */
async function ask(
  live: Live,
  toolbox: ReturnType<typeof liveToolbox>,
  question: string,
  tools: ConnectorTool[],
  instructions: string,
) {
  const id = randomUUID();
  const opened: string[] = [];
  const searches: string[] = [];
  const usage = {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    reasoningTokens: 0,
  };
  const onUsage: NonNullable<AgentRunRequest["onUsage"]> = (event) => {
    usage.requests++;
    usage.inputTokens += event.inputTokens ?? 0;
    usage.outputTokens += event.outputTokens ?? 0;
    usage.cacheReadTokens += event.cacheReadTokens ?? 0;
    usage.reasoningTokens += event.reasoningTokens ?? 0;
  };
  const controller = new AbortController();
  let answer = "";
  let outOfSteps = false;
  let calls = 0;
  let error: string | undefined;
  const started = performance.now();
  try {
    for await (const event of live.runtime.run(
      {
        botId: id,
        threadId: id,
        runId: id,
        instructions,
        prompt: question,
        gatewayPurpose: "misura della memoria: agente che cerca",
        history: [],
        tools,
        model: live.model,
        onUsage,
        executeTool: async (name, args) => {
          // Seven uses of a tool, then the eighth step must be the answer.
          calls++;
          if (calls > LIVE_STEPS - 1) {
            outOfSteps = true;
            return { errore: "Passi finiti: rispondi adesso con quello che hai aperto." };
          }
          if (name === "cerca_memoria") {
            searches.push(text(args.domanda));
            return toolbox.cerca(args);
          }
          if (name === "apri_fonte") {
            const result = await toolbox.apri(args);
            if (!("errore" in result)) opened.push(text(args.fonte).trim());
            return result;
          }
          return { errore: `Strumento sconosciuto: ${name}.` };
        },
      },
      {
        operationId: id,
        traceId: id,
        spaceId: live.scope.spaceId,
        userId: live.scope.userId,
        signal: controller.signal,
      },
    )) {
      if (event.type === "usage" && !event.accounted) await onUsage(event);
      if (event.type === "turn") answer = "";
      if (event.type === "text") answer += event.text;
      if (event.type === "done" && event.text && !answer) answer = event.text;
      // A model that keeps asking for tools after it was told the steps are over is stopped.
      if (usage.requests > LIVE_STEPS || calls > LIVE_STEPS + 2) controller.abort();
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    await live.runtime.abort(id);
  }
  return {
    answer: answer.trim(),
    opened: [...new Set(opened)],
    searches,
    ...usage,
    ms: Math.round(performance.now() - started),
    outOfSteps,
    ...(error ? { error } : {}),
  };
}

async function main() {
  const out = process.env.KOALA_MISURA_OUT ?? join(process.cwd(), "misura-agente");
  const prints = process.env.KOALA_MISURA_IMPRONTE_DIR ?? out;
  await mkdir(out, { recursive: true });
  const all = measureQuestions();
  const ledgerFile = join(out, "consumo.jsonl");
  const entriesFile = join(out, "risposte.jsonl");

  if (flag("--collaudo")) {
    const live = await liveModel();
    try {
      say(`collaudo: modello ${live.model.provider}/${live.model.id}`);
      const reply = await ask(
        live,
        {
          cerca: async () => ({
            trovati: [
              {
                fonte: "prova|1|uno",
                deposito: "foglio",
                giorno: "2026-01-01",
                frammento: "Il colore della porta è verde.",
              },
            ],
          }),
          apri: async () => ({
            fonte: "prova|1|uno",
            giorno: "2026-01-01",
            testo: "Il colore della porta è verde.",
          }),
        } as unknown as ReturnType<typeof liveToolbox>,
        "Di che colore è la porta?",
        LIVE_TOOLS,
        LIVE_INSTRUCTIONS,
      );
      say(JSON.stringify(reply, null, 2));
    } finally {
      await live.close();
    }
    return;
  }

  const entries = await lines<LiveEntry>(entriesFile);
  if (!flag("--conto")) {
    const run = option("--corsa") as LiveRun | undefined;
    if (!run || !["prova", "aperte", "tenute-fuori"].includes(run))
      throw new Error("--corsa prova | aperte | tenute-fuori");
    const limit = Number(option("--limite") ?? 0);
    const done = new Set(
      entries.filter((entry) => entry.run === run && !entry.error).map((entry) => entry.id),
    );
    let asked = liveQuestions(all, run).filter((question) => !done.has(question.id));
    if (limit > 0) asked = asked.slice(0, limit);
    const spent = (await lines<{ id: string }>(ledgerFile)).length;
    if (spent + asked.length > LIVE_QUESTIONS)
      throw new Error(
        `Tetto: ${spent} domande già fatte al modello, ${asked.length} da fare, al massimo ${LIVE_QUESTIONS}.`,
      );

    const units = await corpus(prints);
    const spec = MEASURE_MODELS.find((model) => model.key === "e5-base")!;
    const choice = MEASURE_CHOICES!.models[spec.key]!;
    const service = measureLocalFingerprintModel({
      url: need("KOALA_MISURA_IMPRONTE_URL"),
      model: spec.model,
      style: "tei",
    });
    const coherence = await measureFingerprintCoherence(service);
    const fingerprints = await measureFingerprints(service, prints, {
      query: spec.queryPrefix,
      passage: spec.passagePrefix,
    });
    const index = measureIndex(units, choice.meaning);
    const byWords = measureKeywordSearch(measureIndex(units, MEASURE_CHOICES!.words));
    const byMeaning = await measureMeaningSearch(index, fingerprints);
    const fused = measureWeightedFusion(byWords, byMeaning, choice.fusion as number, "second");
    const toolbox = liveToolbox(index.units, measureMemoryTool(index, fused));
    const live = await liveModel();
    const model = `${live.model.provider}/${live.model.id}`;
    say(
      `agente: corsa «${run}», ${asked.length} domande, modello ${model}, ${units.length} posti, coerenza ${coherence.toFixed(4)}, già fatte ${spent} di ${LIVE_QUESTIONS}`,
    );
    try {
      for (const question of asked) {
        await appendFile(
          ledgerFile,
          `${JSON.stringify({ id: question.id, run, at: new Date().toISOString() })}\n`,
        );
        const reply = await ask(live, toolbox, question.question, LIVE_TOOLS, LIVE_INSTRUCTIONS);
        const entry: LiveEntry = {
          run,
          id: question.id,
          type: question.type,
          holdout: question.holdout,
          question: question.question,
          ...reply,
          cited: liveCited(reply.answer, reply.opened),
          model,
        };
        entries.push(entry);
        await appendFile(entriesFile, `${JSON.stringify(entry)}\n`);
        say(
          `agente: ${question.id} ${reply.requests} richieste, ${reply.inputTokens}+${reply.cacheReadTokens} in ingresso, ${reply.outputTokens} in uscita, ${Math.round(reply.ms / 1000)} s, aperte ${reply.opened.length}, citate ${entry.cited.length}${reply.error ? `, ERRORE ${reply.error.slice(0, 160)}` : ""}`,
        );
      }
      // The same questions, by meaning alone: what the agent is compared with.
      const meaning = await runMeasureArm(
        { name: "significato (e5-base)", counts: true, search: byMeaning },
        liveQuestions(all, run),
      );
      await writeFile(
        join(out, `significato-${run}.jsonl`),
        `${meaning.map((record) => JSON.stringify(record)).join("\n")}\n`,
      );
    } finally {
      await live.close();
    }
  }

  const report: Record<string, unknown> = {
    quando: new Date().toISOString(),
    tetti: { passi: LIVE_STEPS, domande: LIVE_QUESTIONS, previsto: LIVE_EXPECTED },
    domandeFatteAlModello: (await lines(ledgerFile)).length,
  };
  for (const run of ["prova", "aperte", "tenute-fuori"] as const) {
    const asked = liveQuestions(all, run);
    // The last answer of a question counts: a broken one that was asked again is replaced.
    const mine = [
      ...new Map(
        entries.filter((entry) => entry.run === run).map((entry) => [entry.id, entry]),
      ).values(),
    ];
    if (!mine.length) continue;
    const meaning = await lines<{
      questionId: string;
      evidence: { citations: Array<{ source: string; version: number; locator: string }> };
    }>(join(out, `significato-${run}.jsonl`));
    const byId = new Map(meaning.map((record) => [record.questionId, record.evidence.citations]));
    const answerable = asked.filter(
      (question) => question.type !== "senza" && byId.has(question.id),
    );
    const rank = (question: MeasureQuestion) =>
      measureFirstRank(byId.get(question.id) ?? [], question.expected.citations);
    const meaningScore = (list: readonly MeasureQuestion[]) => ({
      conRisposta: list.length,
      fonteGiustaPrimoPosto: share(list.filter((q) => rank(q) === 1).length, list.length),
      fonteGiustaPrimi5: share(list.filter((q) => (rank(q) ?? 99) <= 5).length, list.length),
      fonteGiustaOStessaChatPrimi5: share(
        list.filter((q) =>
          (byId.get(q.id) ?? [])
            .slice(0, 5)
            .some((ref) => q.expected.citations.some((wanted) => wanted.source === ref.source)),
        ).length,
        list.length,
      ),
      superataDavanti: list.filter((q) => {
        const old = measureFirstRank(byId.get(q.id) ?? [], q.expected.superseded);
        return old !== null && old <= 5 && (rank(q) === null || old < rank(q)!);
      }).length,
    });
    report[run] = {
      agente: liveScore(asked, mine),
      soloSignificato: {
        tutte: meaningScore(answerable),
        perTipo: Object.fromEntries(
          LIVE_TYPES.filter((type) => type !== "senza").map((type) => [
            type,
            meaningScore(answerable.filter((q) => q.type === type)),
          ]),
        ),
      },
    };
  }
  await writeFile(join(out, "misura-agente.json"), `${JSON.stringify(report, null, 2)}\n`);
  say(JSON.stringify(report, null, 2));
}

// Only as a command: the product's own measure (product-live.ts) imports the count from here.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
  });
