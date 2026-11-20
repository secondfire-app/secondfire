import { describe, expect, it, vi } from "vitest";
import type { KoalaEvidencePack } from "./koala-practice-retrieval.js";
import {
  KOALA_NO_EVIDENCE_ANSWER,
  KOALA_SPACE_RULES_LAYER,
  koalaAnswerFromEvidence,
  koalaConflictNote,
} from "./koala-practice-retrieval.js";

const citation = (sourceTitle: string, version: number, locator: string) => ({
  passageId: `${sourceTitle}-${version}-${locator}`,
  sourceId: sourceTitle,
  sourceTitle,
  versionId: `${sourceTitle}-${version}`,
  version,
  documentDate: null,
  locator,
  textSha256: "0".repeat(64),
  text: "Testo inventato.",
});
const fact = (value: string, source: ReturnType<typeof citation>) => ({
  factId: value,
  subject: "contratto.foro",
  statement: `Il foro è ${value}.`,
  value,
  version: 1,
  status: "active" as const,
  validFrom: null,
  validTo: null,
  learnedAt: "2026-11-19T00:00:00.000Z",
  activatedAt: "2026-11-19T00:00:00.000Z",
  conflictId: "c1",
  citations: [source],
});
const pack = (extra: Partial<KoalaEvidencePack> = {}): KoalaEvidencePack => ({
  practiceId: "p1",
  question: "Qual è il foro?",
  knownAt: null,
  mode: "parole",
  reread: false,
  facts: [],
  passages: [],
  episodes: [],
  conflicts: [],
  citations: [],
  excluded: [],
  spaceRules: KOALA_SPACE_RULES_LAYER,
  trajectory: {
    searched: true,
    candidates: 0,
    hits: 0,
    rereadOffered: 0,
    chosen: 0,
    modelCalls: 0,
    ms: 0,
  },
  trace: {},
  ...extra,
});

describe("evidence answers", () => {
  it("names both sides of a conflict and their sources, and the sides it cannot show", () => {
    expect(
      koalaConflictNote({
        conflictId: "c1",
        subject: "contratto.foro",
        facts: [
          fact("Tribunale A", citation("Contratto", 1, "pagina 2, passaggio 2")),
          fact("Tribunale B", citation("Lettera", 1, "paragrafo 2")),
        ],
        hiddenSides: 1,
      }),
    ).toBe(
      "Attenzione: conflitto aperto su contratto.foro: «Tribunale A» (Contratto v1, pagina 2, passaggio 2) contro «Tribunale B» (Lettera v1, paragrafo 2) e 1 versione non visibile qui. Serve la decisione di una persona.",
    );
  });

  it("says «non lo so» without any model call when there is no evidence", async () => {
    const complete = vi.fn();
    const gateway = { call: vi.fn() };
    const answer = await koalaAnswerFromEvidence(
      {
        prisma: {} as never,
        gateway: gateway as never,
        model: { provider: "local", model: "m", method: "api-key", complete },
      },
      { spaceId: "s", userId: "u" },
      pack(),
    );
    expect(answer).toEqual({
      answer: KOALA_NO_EVIDENCE_ANSWER,
      citations: [],
      droppedCitations: 0,
      modelCalls: 0,
      trace: null,
    });
    expect(gateway.call).not.toHaveBeenCalled();
  });

  it("drops invented citations and always cites both sides of a conflict", async () => {
    const a = citation("Contratto", 1, "pagina 2, passaggio 2");
    const b = citation("Lettera", 1, "paragrafo 2");
    const conflict = {
      conflictId: "c1",
      subject: "contratto.foro",
      facts: [fact("A", a), fact("B", b)],
      hiddenSides: 0,
    };
    const gateway = {
      call: vi.fn(async (_call: unknown, send: () => Promise<string>) => send()),
    };
    const answer = await koalaAnswerFromEvidence(
      {
        // Koala fork, livelli: no source of this invented pack has a level row, so Privato.
        prisma: { $queryRaw: vi.fn(async () => []) } as never,
        gateway: gateway as never,
        model: {
          provider: "local",
          model: "m",
          method: "api-key",
          complete: async () =>
            JSON.stringify({ answer: "Il foro è A.", citations: [a.passageId, "inventata"] }),
        },
      },
      { spaceId: "s", userId: "u" },
      pack({ facts: conflict.facts, conflicts: [conflict], citations: [a, b] }),
    );
    expect(answer.citations.map((c) => c.passageId)).toEqual([a.passageId, b.passageId]);
    expect(answer.droppedCitations).toBe(1);
    expect(answer.answer).toContain("conflitto aperto su contratto.foro");
    expect(gateway.call).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: "risposta sulla pratica con prove",
        dataLevel: "privato",
      }),
      expect.any(Function),
    );
  });
});
