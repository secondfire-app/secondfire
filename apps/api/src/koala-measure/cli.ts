import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { koalaFakeFingerprintModel } from "@rakazo/adapters";
import { createDb, LocalKeyProvider } from "@rakazo/db";
import { measureAgentSearch, measureMemoryTool, measureScriptedAgent } from "./agent.js";
import { MEASURE_CASE } from "./case/index.js";
import { readMeasureCorpus } from "./corpus.js";
import type { MeasureArm, MeasureArmReport } from "./engine.js";
import {
  measureArmReport,
  measureBestOfGroup,
  measureDifferences,
  measureTypo,
  runMeasureArm,
} from "./engine.js";
import type { MeasureLocalModel } from "./fingerprints.js";
import {
  measureFingerprintCoherence,
  measureFingerprints,
  measureLocalFingerprintModel,
  measureSavedFingerprintModel,
} from "./fingerprints.js";
import { measureLexicon } from "./lexicon.js";
import { MEASURE_CHOICES, MEASURE_MODELS, measureChosenArms, measureExplore } from "./part2.js";
import { measureQuestions } from "./questions/index.js";
import type { MeasureRecord } from "./score.js";
import {
  measureFuzzyKeywordSearch,
  measureIndex,
  measureKeywordSearch,
  measureMeaningSearch,
  measureRankFusion,
  measureWeightedFusion,
} from "./search.js";
import { seedMeasureCase } from "./seed.js";
import {
  measureTodayHistory,
  measureTodayPractice,
  measureTodaySheets,
  measureTodaySidebar,
  measureWithOneWord,
} from "./today.js";

/**
 * Koala fork, misura della memoria: one command.
 *
 *   corepack pnpm koala:misura-memoria [--tenute-fuori]
 *
 * It loads the invented case into a throw-away database, with and without content encryption,
 * asks every arm the questions and writes `registro.jsonl` and `misura.json` in the output
 * folder, as the exam does. Without `--tenute-fuori` the 45 questions kept apart do not run.
 *
 * It needs a database it may fill and throw away: `DATABASE_URL` (the app's restricted role)
 * and `DATABASE_MIGRATION_URL` (the administrator, for the table of words), both on this
 * machine. It never downloads anything and never calls a paid model. A real fingerprint model
 * runs only if its local address and its name are given:
 *   KOALA_MISURA_IMPRONTE_URL, KOALA_MISURA_IMPRONTE_MODELLO,
 *   KOALA_MISURA_IMPRONTE_STILE (tei | openai), KOALA_MISURA_IMPRONTE_DIR (where
 *   fingerprints are saved, once per piece and per question).
 *
 * Parte 2: `--esplora` tries the choices on the open questions for the model that is running
 * (part2.ts); the last run reads the choices written there and the saved fingerprints.
 */
const FAKE_ENDPOINT = "http://127.0.0.1:9/v1";
const say = (line: string) => process.stdout.write(`${line}\n`);

function localDatabase(name: string): string {
  const url = process.env[name];
  if (!url) throw new Error(`Manca ${name}: serve un database di prova su questa macchina.`);
  const { hostname } = new URL(url);
  if (!["127.0.0.1", "localhost", "::1"].includes(hostname))
    throw new Error(`${name} non punta a questa macchina: la misura riempie il database che usa.`);
  return url;
}

function realModel(): MeasureLocalModel | null {
  const url = process.env.KOALA_MISURA_IMPRONTE_URL;
  const model = process.env.KOALA_MISURA_IMPRONTE_MODELLO;
  if (!url || !model) return null;
  return {
    url,
    model,
    style: process.env.KOALA_MISURA_IMPRONTE_STILE === "openai" ? "openai" : "tei",
  };
}

async function main() {
  const withHoldout = process.argv.includes("--tenute-fuori");
  const explore = process.argv.includes("--esplora");
  const out = process.env.KOALA_MISURA_OUT ?? join(process.cwd(), "misura-memoria");
  await mkdir(out, { recursive: true });
  // Fingerprints are saved once and read by every later run: their folder outlives a run's.
  const prints = process.env.KOALA_MISURA_IMPRONTE_DIR ?? out;
  const appUrl = localDatabase("DATABASE_URL");
  const admin = createDb(localDatabase("DATABASE_MIGRATION_URL"), { encryptContent: false });
  const plain = createDb(appUrl, { encryptContent: false });
  const sealed = createDb(appUrl, {
    keyProvider: new LocalKeyProvider([{ id: `misura-${randomUUID()}`, key: randomBytes(32) }]),
    encryptContent: true,
  });
  const label = `misura-${randomUUID().slice(0, 8)}`;
  const all = measureQuestions();
  const questions = withHoldout ? all : all.filter((question) => !question.holdout);
  const answerable = questions.filter((question) => question.type !== "senza");
  const log: MeasureRecord[] = [];
  const reports: Record<string, MeasureArmReport> = {};
  const run = async (
    arm: MeasureArm,
    asked: typeof questions = questions,
    options: Parameters<typeof runMeasureArm>[2] = {},
  ) => {
    const records = await runMeasureArm(arm, asked, options);
    log.push(...records);
    reports[options.mode ?? arm.name] = measureArmReport(all, records, arm.counts, arm.silence);
    return records;
  };

  say(`misura: carico il caso (${label})${explore ? "" : ", in chiaro e cifrato"}`);
  const seedPlain = await seedMeasureCase(plain.prisma, label);
  const units = await readMeasureCorpus(plain.prisma, seedPlain);
  const close = async (directories: string[]) => {
    for (const directory of directories) await rm(directory, { recursive: true, force: true });
    for (const db of [plain, sealed, admin]) {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  };
  if (explore) {
    // Parte 2, primo passo: le prove sulle sole domande aperte, per il modello che è acceso.
    try {
      const local = realModel();
      if (!local) throw new Error("--esplora vuole l'indirizzo e il nome del modello acceso.");
      const spec = MEASURE_MODELS.find((model) => model.model === local.model);
      if (!spec) throw new Error(`${local.model} non è fra i modelli della misura.`);
      const service = measureLocalFingerprintModel(local);
      const coherence = await measureFingerprintCoherence(service);
      say(`misura: ${spec.key}, coerenza ${coherence.toFixed(4)}`);
      const result = await measureExplore({
        units,
        open: all.filter((question) => !question.holdout),
        everyQuestion: all,
        model: spec,
        service,
        directory: prints,
        run: (arm, asked) => run(arm, asked as typeof questions),
      });
      await writeFile(
        join(out, `esplorazione-${spec.key}.json`),
        `${JSON.stringify({ coerenza: coherence, ...result }, null, 2)}\n`,
      );
      await writeFile(
        join(out, `registro-esplorazione-${spec.key}.jsonl`),
        `${log.map((record) => JSON.stringify(record)).join("\n")}\n`,
      );
      say(`misura: esplorazione di ${spec.key} scritta in ${out}`);
    } finally {
      await close([seedPlain.sheetsDirectory]);
    }
    return;
  }
  const seedSealed = await seedMeasureCase(sealed.prisma, `${label}-cifrato`);
  const unitsSealed = await readMeasureCorpus(sealed.prisma, seedSealed);
  const sameCorpus =
    units.length === unitsSealed.length &&
    units.every(
      (unit, index) =>
        unit.key === unitsSealed[index]!.key && unit.text === unitsSealed[index]!.text,
    );
  const lexicon = await measureLexicon(admin.pool, units, label);
  try {
    const index = measureIndex(units);
    const whole = measureIndex(units, { cut: false });
    const keyword = measureKeywordSearch(index);
    const fake = await measureMeaningSearch(
      index,
      await measureFingerprints(koalaFakeFingerprintModel(FAKE_ENDPOINT), out),
    );
    const tool = measureMemoryTool(index, keyword);

    // 1. Com'è oggi, deposito per deposito, in chiaro e cifrato.
    const today = (
      prisma: typeof plain.prisma,
      seed: typeof seedPlain,
      suffix = "",
    ): MeasureArm[] => [
      {
        name: `oggi: fogli (Cerca nei fogli)${suffix}`,
        group: `oggi${suffix}`,
        silence: "vuoto",
        counts: true,
        search: measureTodaySheets(seed),
      },
      {
        name: `oggi: barra laterale (ILIKE)${suffix}`,
        group: `oggi${suffix}`,
        silence: "vuoto",
        counts: true,
        search: measureTodaySidebar(prisma, seed),
      },
      {
        name: `oggi: search_history degli agenti${suffix}`,
        group: `oggi${suffix}`,
        silence: "vuoto",
        counts: true,
        search: measureTodayHistory(prisma, seed),
      },
      {
        name: `oggi: memoria della pratica${suffix}`,
        group: `oggi${suffix}`,
        silence: "vuoto",
        counts: true,
        search: measureTodayPractice(prisma, seed),
      },
    ];
    const oneWord = (arms: MeasureArm[], suffix = ""): MeasureArm[] =>
      arms.slice(0, 3).map((arm) => ({
        ...arm,
        name: arm.name.replace(suffix, "").replace("oggi:", "oggi, una parola sola:") + suffix,
        group: `oggi, una parola sola${suffix}`,
        search: measureWithOneWord(arm.search),
      }));
    for (const [prisma, seed, suffix] of [
      [plain.prisma, seedPlain, ""],
      [sealed.prisma, seedSealed, " (cifrato)"],
    ] as const) {
      const arms = today(prisma, seed, suffix);
      const runs: MeasureRecord[][] = [];
      for (const arm of arms) runs.push(await run(arm));
      const best = measureBestOfGroup(
        questions,
        runs,
        `oggi: il deposito giusto fra i quattro${suffix}`,
      );
      log.push(...best);
      reports[best[0]!.mode] = measureArmReport(all, best, true, "vuoto");
      const single: MeasureRecord[][] = [];
      for (const arm of oneWord(arms, suffix)) single.push(await run(arm));
      // The practice memory already takes the words one by one.
      const bestSingle = measureBestOfGroup(
        questions,
        [...single, runs[3]!],
        `oggi, una parola sola: il deposito giusto${suffix}`,
      );
      log.push(...bestSingle);
      reports[bestSingle[0]!.mode] = measureArmReport(all, bestSingle, true, "vuoto");
    }

    // 2. Testo pieno italiano su tutti i depositi insieme, con e senza pezzi, in chiaro e cifrato.
    const unified = await run({
      name: "parole, tutti i depositi (BM25, testi a pezzi)",
      counts: true,
      search: keyword,
    });
    await run({
      name: "parole, tutti i depositi (BM25, testi interi)",
      counts: true,
      search: measureKeywordSearch(whole),
    });
    const unifiedSealed = await run({
      name: "parole, tutti i depositi (BM25, testi a pezzi) (cifrato)",
      counts: true,
      search: measureKeywordSearch(measureIndex(unitsSealed)),
    });

    // 3. Lo stesso con unaccent e trigrammi, e la prova con gli errori di battitura.
    const fuzzy: MeasureArm = {
      name: "parole + unaccent e trigrammi",
      counts: true,
      search: measureFuzzyKeywordSearch(index, lexicon),
    };
    await run(fuzzy);
    const typo = { ask: (question: (typeof questions)[number]) => measureTypo(question.question) };
    await run({ name: "parole", counts: true, search: keyword }, answerable, {
      ...typo,
      mode: "battitura: parole, tutti i depositi",
    });
    await run(fuzzy, answerable, { ...typo, mode: "battitura: parole + unaccent e trigrammi" });

    // 4. L'impronta finta: prova che «significato» e le fusioni girano. I numeri non contano.
    await run({ name: "significato (impronta finta)", counts: false, search: fake });
    await run({
      name: "fusione per ranghi (impronta finta)",
      counts: false,
      search: measureRankFusion(keyword, fake),
    });
    await run({
      name: "fusione pesata (impronta finta)",
      counts: false,
      search: measureWeightedFusion(keyword, fake),
    });
    await run({
      name: "agente con copione: una ricerca",
      silence: "vuoto",
      counts: false,
      search: measureAgentSearch(tool, index, measureScriptedAgent()),
    });
    await run({
      name: "agente con copione: libro più ricerca",
      silence: "vuoto",
      counts: false,
      search: measureAgentSearch(tool, index, measureScriptedAgent({ book: true })),
    });

    // Parte 2: i modelli veri, con le scelte fatte sulle domande aperte e le impronte salvate.
    if (MEASURE_CHOICES) {
      await run({
        name: "parole, tutti i depositi (pezzi scelti nella parte 2)",
        counts: true,
        search: measureKeywordSearch(measureIndex(units, MEASURE_CHOICES.words)),
      });
      for (const model of MEASURE_MODELS) {
        const running = realModel();
        const service =
          running?.model === model.model
            ? measureLocalFingerprintModel(running)
            : measureSavedFingerprintModel(model.model);
        for (const arm of await measureChosenArms({
          units,
          model,
          service,
          directory: prints,
          choice: MEASURE_CHOICES,
        }))
          await run(arm);
      }
    }

    const messages = MEASURE_CASE.chats.flatMap((chat) => chat.messages);
    const summary = {
      quando: new Date().toISOString(),
      caso: {
        chat: MEASURE_CASE.chats.length,
        messaggi: messages.length,
        fogli: MEASURE_CASE.sheets.length,
        righeDiAppunti: MEASURE_CASE.notes.reduce((count, note) => count + note.lines.length, 0),
        fattiDellaPratica: MEASURE_CASE.practice.facts.length,
        postiCheSiPossonoTrovare: units.length,
        pezzi: index.list.length,
        paroleNellaTabella: lexicon.words,
      },
      domande: {
        fatte: questions.length,
        tenuteFuoriFatte: withHoldout,
        tenuteFuori: all.filter((question) => question.holdout).length,
      },
      cifratura: {
        stessoTestoLettoDaiDepositi: sameCorpus,
        domandeConRisultatiDiversi: {
          "parole, tutti i depositi (BM25, testi a pezzi)": measureDifferences(
            unified,
            unifiedSealed,
          ),
        },
      },
      bracci: reports,
    };
    await writeFile(
      join(out, "registro.jsonl"),
      `${log.map((record) => JSON.stringify(record)).join("\n")}\n`,
    );
    await writeFile(join(out, "misura.json"), `${JSON.stringify(summary, null, 2)}\n`);
    say(
      `misura: ${questions.length} domande, ${Object.keys(reports).length} bracci, scritti in ${out}`,
    );
  } finally {
    await lexicon.drop();
    await close([seedPlain.sheetsDirectory, seedSealed.sheetsDirectory]);
  }
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
