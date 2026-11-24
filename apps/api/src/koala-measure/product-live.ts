import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { KoalaMemorySearchDeps, KoalaMemoryTimeMode } from "@rakazo/adapters";
import {
  contentKeyProviderFromEnv,
  createSecretStore,
  KOALA_MEMORY_ASK_STEPS,
  koalaAnswerMemory,
  koalaFingerprintCoherence,
  koalaFingerprintServiceFromEnv,
  koalaGateway,
  koalaIndexSpaceMemory,
  koalaMemoryFingerprints,
  koalaSearchMemory,
  PiAgentRuntime,
  unwrapEnvFromKeyManager,
} from "@rakazo/adapters";
import type { KoalaExamPassageRef } from "@rakazo/core";
import { createDb, koalaMemoryIndexCounts } from "@rakazo/db";
import type { ExecutorDeps } from "../../../../packages/adapters/src/runs/executor/executor-deps.js";
import { resolveRunModel } from "../../../../packages/adapters/src/runs/turn/run-model.js";
import { koalaMemorySheetSources } from "../koala-memory-sheets-source.js";
import type { LiveEntry } from "./agent-live.js";
import { liveQuestions, liveScore } from "./agent-live.js";
import { measureArmReport, runMeasureArm } from "./engine.js";
import type { MeasureQuestion } from "./questions/index.js";
import {
  measureBlindQuestions,
  measureNewTimeQuestions,
  measureQuestions,
  measureSecondBlindQuestions,
} from "./questions/index.js";
import type { MeasureSearch } from "./search.js";
import { seedMeasureCase } from "./seed.js";

/**
 * Koala fork, misura della memoria con il codice del prodotto (23/11/2026). The same case and
 * the same questions as the bench, asked to the product: its index (koala_memory_pieces), its
 * single search (koalaSearchMemory) and its «Chiedi alla memoria» (koalaAskMemory). The bench
 * stays the yardstick: it loads the case, knows the expected sources and counts.
 *
 *   tsx apps/api/src/koala-measure/product-live.ts --prepara
 *       loads the case into the installation's database and indexes it with the product's sweep
 *   tsx … --ricerca [--tenute-fuori]
 *       the single search on the 150 questions (the kept-apart ones only with the flag)
 *   tsx … --agente aperte | tenute-fuori | tempo-prima | tempo-dopo [--limite N]
 *       «Chiedi alla memoria» with the model a person connected (KOALA_MISURA_PERSONA)
 *   tsx … --conto
 *       counts again from the saved answers, without calling anything
 *
 * It runs inside an installation (the test copy), on the server side, as agent-live.ts does.
 * FIXED before any question was asked to the product: the questions (the 42 and 28 of the
 * agent's measure, and the 30 new ones about time), the cap (8 model responses a question, 140
 * questions in all), and the count (liveScore of agent-live.ts, unchanged).
 */
// The first measure (version of e5d11464e) asked 130 of its 140. The second version is measured
// apart, in its own folder: 42 and 30 as checks, the 40 blind ones as the proof, 120 at most.
export const PRODUCT_QUESTIONS = Number(process.env.KOALA_MISURA_TETTO ?? 140);
type Run = "aperte" | "tenute-fuori" | "tempo-prima" | "tempo-dopo" | "cieche" | "cieche-2";
const RUNS: readonly Run[] = [
  "aperte",
  "tenute-fuori",
  "tempo-prima",
  "tempo-dopo",
  "cieche",
  "cieche-2",
];
/**
 * What an answer of the product adds to the bench's record. `cited` holds the sources of a
 * WRITTEN answer only: when the check stops it (`esito` vicina or niente) the person reads no
 * answer, so nothing counts as cited. `proposte` are the sources the agent named before the
 * check, kept to count the right answers the check blocks.
 */
type ProductEntry = LiveEntry & {
  corsa: Run;
  superate: string[];
  modo: string;
  esito?: "risposta" | "vicina" | "niente";
  proposte?: string[];
  vicine?: string[];
  controllo?: string;
  controlloMs?: number;
};
const timeOf = (run: Run): KoalaMemoryTimeMode => (run === "tempo-prima" ? "prima" : "dopo");

export type ProductSaved = {
  label: string;
  spaceId: string;
  askerId: string;
  refs: Record<"message" | "document" | "passage" | "fact" | "episode", Array<[string, unknown]>>;
};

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
const refKey = (ref: KoalaExamPassageRef) => `${ref.source}|${ref.version}|${ref.locator}`;
function percentile(values: readonly number[], fraction: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)]!;
}

/** From a place of the product's index to the place of the case the questions expect. */
export function productRef(saved: ProductSaved["refs"]) {
  const maps = Object.fromEntries(
    Object.entries(saved).map(([kind, entries]) => [kind, new Map(entries)]),
  ) as Record<keyof ProductSaved["refs"], Map<string, unknown>>;
  return (key: string): KoalaExamPassageRef | null => {
    const [kind, ...rest] = key.split(":");
    const id = rest.join(":");
    if (kind === "message") return (maps.message.get(id) as KoalaExamPassageRef) ?? null;
    if (kind === "fact" || kind === "passage" || kind === "episode")
      return (maps[kind].get(id) as KoalaExamPassageRef) ?? null;
    if (kind === "sheet") return { source: `foglio:${id}`, version: 1, locator: "foglio" };
    if (kind === "note") {
      const [document, line] = [rest.slice(0, -1).join(":"), rest.at(-1)];
      const source = maps.document.get(document) as string | undefined;
      return source ? { source, version: 1, locator: `riga ${line}` } : null;
    }
    return null;
  };
}

function searchDeps(prisma: ReturnType<typeof createDb>["prisma"], spaceId: string) {
  const service = koalaFingerprintServiceFromEnv();
  if (!service) throw new Error("Manca KOALA_FINGERPRINT_URL: la misura vuole il servizio vero.");
  const fingerprints = koalaMemoryFingerprints(koalaGateway(prisma), service);
  if (!fingerprints) throw new Error("Il modello delle impronte non è fra quelli approvati.");
  return {
    service,
    deps: { prisma, fingerprints, sheets: { spaceId } } satisfies KoalaMemorySearchDeps,
  };
}

/** The product's single search as an arm of the bench: the places it returns, in order. */
export function productSearchArm(
  deps: KoalaMemorySearchDeps,
  actor: { spaceId: string; userId: string },
  toRef: ReturnType<typeof productRef>,
) {
  return {
    name: "prodotto: ricerca unica",
    counts: true,
    search: productSearch(deps, actor, toRef),
  };
}

function productSearch(
  deps: KoalaMemorySearchDeps,
  actor: { spaceId: string; userId: string },
  toRef: ReturnType<typeof productRef>,
): MeasureSearch {
  return async (question) => {
    const result = await koalaSearchMemory(deps, actor, { query: question, limit: 20 });
    const hits = result.sources.flatMap((source) => {
      const ref = toRef(source.key);
      return ref ? [{ key: refKey(ref), ref, score: source.score }] : [];
    });
    return { hits, confidence: hits[0]?.score ?? 0, modelCalls: 1 };
  };
}

/** The product's runtime and the model the person connected, resolved on the server side. */
async function liveModel() {
  const email = need("KOALA_MISURA_PERSONA").trim().toLowerCase();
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
  const model = await resolveRunModel(
    { prisma: db.prisma, secretStore, runtime, secrets: [] } as unknown as ExecutorDeps,
    { userId: user.id, spaceId },
  );
  return {
    runtime,
    model,
    close: async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    },
  };
}

async function main() {
  const out = process.env.KOALA_MISURA_OUT ?? join(process.cwd(), "misura-prodotto");
  await mkdir(out, { recursive: true });
  const savedFile = join(out, "caso-prodotto.json");
  const ledgerFile = join(out, "consumo.jsonl");
  const entriesFile = join(out, "risposte.jsonl");
  await unwrapEnvFromKeyManager();

  if (flag("--prepara")) {
    // The app's own login, as the bench loads the case: the fixtures name the system context
    // themselves, and the content is sealed as the installation seals it.
    const admin = createDb(need("DATABASE_URL"), { keyProvider: contentKeyProviderFromEnv() });
    try {
      const label = `prodotto-${randomUUID().slice(0, 8)}`;
      say(`prodotto: carico il caso (${label})`);
      const seed = await seedMeasureCase(admin.prisma, label);
      const { service, deps } = searchDeps(admin.prisma, seed.spaceId);
      const coherence = await koalaFingerprintCoherence(service.model);
      say(`prodotto: servizio ${service.name}, coerenza ${coherence.toFixed(4)}`);
      const started = performance.now();
      for (;;) {
        const pass = await koalaIndexSpaceMemory(
          {
            prisma: admin.prisma,
            fingerprints: deps.fingerprints,
            sheets: {
              spaceId: seed.spaceId,
              list: () => koalaMemorySheetSources(seed.sheetsDirectory),
            },
          },
          seed.spaceId,
          { settleMs: 0, messages: 100_000, fingerprints: 100_000 },
        );
        say(
          `prodotto: passata ${JSON.stringify(pass.deposits)} impronte ${JSON.stringify(pass.fingerprints)}`,
        );
        if (!pass.more && !pass.fingerprints.waiting) break;
        if (pass.fingerprints.service !== "acceso")
          throw new Error("Il servizio delle impronte non risponde.");
      }
      const seconds = Math.round((performance.now() - started) / 100) / 10;
      // A second pass must write nothing: the command can be repeated without doubles.
      const again = await koalaIndexSpaceMemory(
        {
          prisma: admin.prisma,
          fingerprints: deps.fingerprints,
          sheets: {
            spaceId: seed.spaceId,
            list: () => koalaMemorySheetSources(seed.sheetsDirectory),
          },
        },
        seed.spaceId,
        { settleMs: 0 },
      );
      const counts = await koalaMemoryIndexCounts(admin.prisma, seed.spaceId);
      const saved: ProductSaved = {
        label,
        spaceId: seed.spaceId,
        askerId: seed.askerId,
        refs: {
          message: [...seed.refs.message],
          document: [...seed.refs.document],
          passage: [...seed.refs.passage],
          fact: [...seed.refs.fact],
          episode: [...seed.refs.episode],
        },
      };
      await writeFile(savedFile, JSON.stringify(saved));
      const report = { label, secondi: seconds, conteggi: counts, secondaPassata: again.deposits };
      await writeFile(join(out, "indice.json"), `${JSON.stringify(report, null, 2)}\n`);
      say(JSON.stringify(report, null, 2));
    } finally {
      await admin.prisma.$disconnect();
      await admin.pool.end();
    }
    return;
  }

  const saved = JSON.parse(await readFile(savedFile, "utf8")) as ProductSaved;
  const toRef = productRef(saved.refs);
  const actor = { spaceId: saved.spaceId, userId: saved.askerId };
  const sources = undefined;
  const everyQuestion = measureQuestions(sources);
  const timeQuestions = measureNewTimeQuestions(sources);

  if (flag("--ricerca")) {
    // The app's own login: row-level security decides what the person finds, as in the product.
    const db = createDb(need("DATABASE_URL"), { keyProvider: contentKeyProviderFromEnv() });
    try {
      const { deps } = searchDeps(db.prisma, saved.spaceId);
      const asked = everyQuestion.filter((question) => flag("--tenute-fuori") || !question.holdout);
      const arm = productSearchArm(deps, actor, toRef);
      // Once without counting: the index is loaded into memory, as in a running installation.
      await arm.search("prezzo");
      const records = await runMeasureArm(arm, asked);
      const time = await runMeasureArm(
        { ...arm, name: "prodotto: ricerca unica, tempo" },
        timeQuestions,
      );
      const ms = records.map((record) => record.trajectory.ms);
      const report = {
        quando: new Date().toISOString(),
        domande: asked.length,
        ricerca: measureArmReport(asked, records, true),
        tempoNuove: measureArmReport(timeQuestions, time, true),
        millisecondi: {
          meta: percentile(ms, 0.5),
          p95: percentile(ms, 0.95),
          massimo: Math.max(...ms),
        },
      };
      await writeFile(
        join(out, "ricerca.jsonl"),
        `${[...records, ...time].map((record) => JSON.stringify(record)).join("\n")}\n`,
      );
      await writeFile(join(out, "ricerca.json"), `${JSON.stringify(report, null, 2)}\n`);
      say(JSON.stringify(report, null, 2));
    } finally {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
    return;
  }

  const blindQuestions = measureBlindQuestions(sources);
  const secondBlindQuestions = measureSecondBlindQuestions(sources);
  const questionsOf = (run: Run): MeasureQuestion[] =>
    run === "aperte" || run === "tenute-fuori"
      ? liveQuestions(everyQuestion, run)
      : run === "cieche"
        ? blindQuestions
        : run === "cieche-2"
          ? secondBlindQuestions
          : timeQuestions;
  const entries = await lines<ProductEntry>(entriesFile);

  if (flag("--agente")) {
    const run = option("--agente") as Run;
    if (!RUNS.includes(run)) throw new Error(`--agente ${RUNS.join(" | ")}`);
    const limit = Number(option("--limite") ?? 0);
    const done = new Set(
      entries.filter((entry) => entry.corsa === run && !entry.error).map((entry) => entry.id),
    );
    let asked = questionsOf(run).filter((question) => !done.has(question.id));
    if (limit > 0) asked = asked.slice(0, limit);
    const spent = (await lines(ledgerFile)).length;
    if (spent + asked.length > PRODUCT_QUESTIONS)
      throw new Error(
        `Tetto: ${spent} domande già fatte al modello, ${asked.length} da fare, al massimo ${PRODUCT_QUESTIONS}.`,
      );
    const db = createDb(need("DATABASE_URL"), { keyProvider: contentKeyProviderFromEnv() });
    const live = await liveModel();
    const model = `${live.model.provider}/${live.model.id}`;
    say(
      `prodotto: corsa «${run}», ${asked.length} domande, modello ${model}, già fatte ${spent} di ${PRODUCT_QUESTIONS}`,
    );
    try {
      const { deps } = searchDeps(db.prisma, saved.spaceId);
      const map = (keys: readonly string[]) =>
        keys.flatMap((key) => {
          const ref = toRef(key);
          return ref ? [refKey(ref)] : [];
        });
      for (const question of asked) {
        await appendFile(
          ledgerFile,
          `${JSON.stringify({ id: question.id, run, at: new Date().toISOString() })}\n`,
        );
        // The product's way: the agent proposes, the check decides what the person reads.
        const reply = await koalaAnswerMemory(
          { ...deps, runtime: live.runtime, model: live.model },
          actor,
          question.question,
          // The day of the case: its last message is of 19 November 2026.
          { time: timeOf(run), today: "2026-11-23" },
        );
        const written = reply.outcome === "risposta";
        const entry: ProductEntry = {
          run:
            run === "tenute-fuori" || run === "cieche" || run === "cieche-2"
              ? "tenute-fuori"
              : "aperte",
          corsa: run,
          id: question.id,
          type: question.type,
          holdout: question.holdout,
          question: question.question,
          answer: reply.raw,
          cited: written ? map(reply.sources.map((source) => source.key)) : [],
          superate: written ? map(reply.superseded.map((source) => source.key)) : [],
          esito: reply.outcome,
          proposte: map(reply.proposed.map((source) => source.key)),
          vicine: reply.outcome === "vicina" ? map(reply.sources.map((source) => source.key)) : [],
          ...(reply.check ? { controllo: reply.check.raw, controlloMs: reply.check.ms } : {}),
          opened: map(reply.opened),
          searches: reply.searches,
          requests: reply.requests,
          inputTokens: reply.inputTokens,
          outputTokens: reply.outputTokens,
          cacheReadTokens: reply.cacheReadTokens,
          reasoningTokens: reply.reasoningTokens,
          ms: reply.ms,
          outOfSteps: reply.outOfSteps,
          ...(reply.error ? { error: reply.error } : {}),
          model,
          modo: reply.mode,
        };
        entries.push(entry);
        await appendFile(entriesFile, `${JSON.stringify(entry)}\n`);
        say(
          `prodotto: ${question.id} ${reply.requests} richieste, ${reply.inputTokens}+${reply.cacheReadTokens} in ingresso, ${reply.outputTokens} in uscita, ${Math.round(reply.ms / 1000)} s, aperte ${reply.opened.length}, esito ${reply.outcome}, citate ${entry.cited.length}${reply.error ? `, ERRORE ${reply.error.slice(0, 160)}` : ""}`,
        );
      }
    } finally {
      await live.close();
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  }

  const report: Record<string, unknown> = {
    quando: new Date().toISOString(),
    // Eight for the agent and one for the check.
    tetti: { richieste: KOALA_MEMORY_ASK_STEPS + 1, domande: PRODUCT_QUESTIONS },
    domandeFatteAlModello: (await lines(ledgerFile)).length,
  };
  for (const run of RUNS) {
    // The last answer of a question counts: a broken one that was asked again is replaced.
    const mine = [
      ...new Map(
        entries.filter((entry) => entry.corsa === run).map((entry) => [entry.id, entry]),
      ).values(),
    ];
    if (!mine.length) continue;
    report[run] = liveScore(questionsOf(run), mine);
    // What the check did, in whole questions: every run of the product has it.
    const asked = new Map(questionsOf(run).map((question) => [question.id, question]));
    const expected = (entry: ProductEntry) =>
      asked.get(entry.id)?.expected.citations.map(refKey) ?? [];
    const answerable = mine.filter((entry) => asked.get(entry.id)?.type !== "senza");
    const none = mine.filter((entry) => asked.get(entry.id)?.type === "senza");
    const right = answerable.filter((entry) =>
      entry.cited.some((key) => expected(entry).includes(key)),
    );
    const wronglySilent = answerable.filter((entry) => !entry.cited.length);
    // The cost of the check: the agent had named the right source and the check stopped it.
    const blocked = wronglySilent.filter((entry) =>
      (entry.proposte ?? []).some((key) => expected(entry).includes(key)),
    );
    const neighbour = none.filter((entry) => entry.cited.length > 0);
    const checkMs = mine.flatMap((entry) => (entry.controlloMs ? [entry.controlloMs] : []));
    const slow = mine.filter((entry) => entry.ms > 90_000 || entry.error).map((entry) => entry.id);
    const ids = (list: readonly ProductEntry[]) => list.map((entry) => entry.id);
    const count = (esito: ProductEntry["esito"], list: readonly ProductEntry[]) =>
      list.filter((entry) => entry.esito === esito).length;
    report[`${run}: controllo`] = {
      conRisposta: {
        domande: answerable.length,
        rispostaScrittaConLaFonteGiusta: right.length,
        rispostaScrittaConUnAltraFonte: ids(
          answerable.filter((entry) => entry.cited.length && !right.includes(entry)),
        ),
        senzaRispostaScritta: ids(wronglySilent),
        diCuiCosaVicina: count("vicina", answerable),
        diCuiBloccateDalControlloConLaFonteGiusta: ids(blocked),
      },
      senzaRisposta: {
        domande: none.length,
        nessunaRispostaScritta: none.length - neighbour.length,
        diCuiNonNeAbbiamoParlato: count("niente", none),
        diCuiCosaVicina: count("vicina", none),
        rispostaConIlDatoDiUnVicino: ids(neighbour),
      },
      controllo: {
        fatti: checkMs.length,
        secondiMeta: checkMs.length ? Math.round(percentile(checkMs, 0.5) / 100) / 10 : null,
        secondi95: checkMs.length ? Math.round(percentile(checkMs, 0.95) / 100) / 10 : null,
      },
      richiesteMassime: Math.max(...mine.map((entry) => entry.requests)),
      oltre90SecondiOFermate: slow,
    };
    if (run === "cieche-2") {
      // The rule for taking «sperimentale» away, set by the coordinator before the questions
      // were written. A question without an answer is right when the person reads no written
      // answer: «Non ne abbiamo parlato.» or «Ho trovato una cosa vicina» (the sources, never
      // as an answer). A written answer there is «il dato di un vicino».
      report.regola = {
        nonNeAbbiamoParlato: `${none.length - neighbour.length} su ${none.length} (almeno 11 su 12)`,
        rispostaConIlDatoDiUnVicino: `${neighbour.length} (zero)`,
        fonteGiusta: `${right.length} su ${answerable.length} (almeno 21 su 28)`,
        tacePerErrore: `${wronglySilent.length} su ${answerable.length} (al massimo 4)`,
        oltre90SecondiOFermate: slow,
        passa:
          answerable.length === 28 &&
          none.length === 12 &&
          none.length - neighbour.length >= 11 &&
          neighbour.length === 0 &&
          right.length >= 21 &&
          wronglySilent.length <= 4 &&
          slow.length === 0,
      };
    }
  }
  await writeFile(join(out, "misura-prodotto.json"), `${JSON.stringify(report, null, 2)}\n`);
  say(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
  });
