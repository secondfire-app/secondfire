import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { KoalaMemoryFingerprints } from "@rakazo/adapters";
import { koalaIndexSpaceMemory } from "@rakazo/adapters";
import { koalaFingerprintPassage, koalaFingerprintQuestion } from "@rakazo/core";
import { createDb, koalaMemoryIndexCounts } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaMemorySheetSources } from "../koala-memory-sheets-source.js";
import { measureArmReport, runMeasureArm } from "./engine.js";
import { productRef, productSearchArm } from "./product-live.js";
import { measureQuestions } from "./questions/index.js";
import type { MeasureSeed } from "./seed.js";
import { seedMeasureCase } from "./seed.js";

/**
 * Koala fork, misura della memoria: the product's index and single search give the numbers of
 * the bench. No model runs here: the fingerprints are the ones the measure of part 2 saved
 * (KOALA_MISURA_IMPRONTE_DIR), found again by the exact text the product sends to the model.
 * A piece cut differently, or a missing prefix, finds no saved fingerprint and fails the test.
 * Off unless both a database and the saved fingerprints are given.
 */
const MODEL = "intfloat/multilingual-e5-base";
const directory = process.env.KOALA_MISURA_IMPRONTE_DIR;

describe.skipIf(process.env.VERIFY_DATABASE !== "1" || !directory)(
  "misura della memoria: il prodotto dà i numeri del banco",
  () => {
    let db: ReturnType<typeof createDb>;
    let seed: MeasureSeed;
    const saved = new Map<string, number[]>();
    const missing: string[] = [];
    const lookup = (text: string) => {
      const key = createHash("sha256").update(`${MODEL}\n${text}`).digest("hex");
      const vector = saved.get(key);
      if (vector) return vector;
      // A text the measure never saw (a note every new space is born with): it gets a
      // fingerprint that is near nothing, and the test counts how many there are.
      missing.push(text);
      return new Array<number>(768).fill(0);
    };
    const fingerprints: KoalaMemoryFingerprints = {
      name: `local/${MODEL}`,
      ofQuestion: async (_actor, question) => lookup(koalaFingerprintQuestion(question)),
      ofPassages: async (_actor, texts) =>
        texts.map((text) => lookup(koalaFingerprintPassage(text))),
    };

    beforeAll(async () => {
      const file = join(directory!, "impronte-intfloat-multilingual-e5-base.jsonl");
      for (const line of (await readFile(file, "utf8")).split("\n")) {
        if (!line) continue;
        const row = JSON.parse(line) as { key: string; vector: number[] };
        saved.set(row.key, row.vector);
      }
      db = createDb(process.env.DATABASE_URL!, { encryptContent: true });
      seed = await seedMeasureCase(db.prisma, `parita-${Date.now().toString(36)}`);
      for (;;) {
        const pass = await koalaIndexSpaceMemory(
          {
            prisma: db.prisma,
            fingerprints,
            sheets: {
              spaceId: seed.spaceId,
              list: () => koalaMemorySheetSources(seed.sheetsDirectory),
            },
          },
          seed.spaceId,
          { settleMs: 0, messages: 100_000, fingerprints: 100_000 },
        );
        if (!pass.more && !pass.fingerprints.waiting) break;
        if (pass.fingerprints.service !== "acceso") break;
      }
    }, 1_800_000);

    afterAll(async () => {
      if (seed) await rm(seed.sheetsDirectory, { recursive: true, force: true });
      await db?.pool.end();
    });

    it("indexes the whole case with the pieces the bench chose", async () => {
      // Every piece of the case is cut as the bench cut it: only the notes a new space is born
      // with, which are not of the case, have no saved fingerprint.
      expect(missing.length).toBeLessThanOrEqual(8);
      for (const text of missing) expect(text.startsWith("passage: ")).toBe(true);
      const counts = await koalaMemoryIndexCounts(db.prisma, seed.spaceId);
      const places = Object.fromEntries(counts.map((row) => [row.deposit, row.places]));
      // 1.584 messages, 40 sheets, the case's 150 note lines among the agents' notes, the
      // practice's valid facts, passages and episodes.
      expect(places.chat).toBe(1584);
      expect(places.foglio).toBe(40);
      expect(places.appunti).toBeGreaterThanOrEqual(150);
      expect(places.pratica).toBeGreaterThan(80);
      for (const row of counts) expect(row.fingerprints).toBe(row.pieces);
    });

    it("finds the right source in the first five as the bench does: 68 and 69 in a hundred", async () => {
      const questions = measureQuestions();
      const arm = productSearchArm(
        { prisma: db.prisma, fingerprints, sheets: { spaceId: seed.spaceId } },
        { spaceId: seed.spaceId, userId: seed.askerId },
        productRef({
          message: [...seed.refs.message],
          document: [...seed.refs.document],
          passage: [...seed.refs.passage],
          fact: [...seed.refs.fact],
          episode: [...seed.refs.episode],
        }),
      );
      const report = measureArmReport(questions, await runMeasureArm(arm, questions), true);
      const percent = (share: number) => Math.round(share * 100);
      const numbers = {
        aperte: percent(report.aperte.all.top5),
        tenuteFuori: percent(report.tenuteFuori!.all.top5),
        perTipo: Object.fromEntries(
          Object.entries(report.aperte.byType).map(([type, score]) => [type, percent(score.top5)]),
        ),
      };
      process.stdout.write(`prodotto, fonte giusta nei primi 5: ${JSON.stringify(numbers)}\n`);
      expect(numbers.aperte).toBeGreaterThanOrEqual(68);
      expect(numbers.tenuteFuori).toBeGreaterThanOrEqual(69);
    }, 600_000);
  },
);
