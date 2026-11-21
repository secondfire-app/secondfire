import { randomUUID } from "node:crypto";
import type { KoalaPracticeModel } from "@rakazo/adapters";
import { koalaItalianTermSet, koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedDocx, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import type { KoalaFactView, KoalaSourceVersionAdded, PrismaClient } from "@rakazo/db";
import {
  addKoalaPracticePerson,
  addKoalaSourceVersion,
  bindKoalaPracticeWork,
  confirmKoalaFact,
  correctKoalaFact,
  createKoalaPractice,
  proposeKoalaFact,
  recordKoalaEpisode,
  revokeKoalaMemory,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";

/**
 * Koala fork, memoria fase 3: the invented extended case behind the chain tests and the exam.
 * Every name, text and number is invented. Three practices of one company (two of the same
 * client), another company, a contract in two versions, a letter that contradicts it, a
 * revoked secret with what was made from it, and a chat given to the first practice.
 */
export const KOALA_CASE = {
  sources: {
    contratto: "Contratto di manutenzione",
    lettera: "Lettera del fornitore",
    preventivo: "Preventivo impianto",
    fornitura: "Contratto di fornitura",
  },
  contractV1: [
    [
      "Contratto inventato di manutenzione tra Officine Inventate S.r.l. e Studio Prova.",
      "Art. 1 - Durata: dodici mesi dalla firma.",
      "Art. 2 - Canone: 1.200 euro al mese.",
    ],
    [
      "Art. 3 - Preavviso di disdetta: sessanta giorni.",
      "Art. 4 - Foro competente: Tribunale di Città Inventata.",
      "Allegato inventato senza altre clausole.",
    ],
  ],
  contractV2: [
    "Contratto inventato di manutenzione tra Officine Inventate S.r.l. e Studio Prova, seconda stesura.",
    "Art. 1 - Durata: ventiquattro mesi dalla firma.",
    "Art. 2 - Canone: 1.200 euro al mese.",
    "Art. 3 - Preavviso di disdetta: trenta giorni.",
    "Art. 4 - Foro competente: Tribunale di Città Inventata.",
    "Art. 5 - Penale per ritardo: 50 euro al giorno.",
  ],
  letter: [
    "Lettera inventata del fornitore Studio Prova alle Officine Inventate.",
    "Il foro competente sarà il Tribunale di Milano Inventata.",
  ],
  estimate: ["Preventivo inventato per un impianto nuovo.", "Importo del preventivo: 8.000 euro."],
  supply: [
    "Contratto inventato di fornitura di farine con Panificio Immaginario.",
    "Durata: trentasei mesi.",
    "Preavviso di disdetta: novanta giorni.",
    "Fornitore: Mulino Fantasia.",
  ],
  elsewhere: ["Durata: sei mesi.", "Preavviso di disdetta: quindici giorni."],
} as const;

export type KoalaCase = {
  company: KoalaPracticeCompany;
  elsewhere: KoalaPracticeCompany;
  practices: { officine: string; preventivo: string; panificio: string; altrove: string };
  /** The moment after the first facts and before the corrections: «prima della correzione». */
  beforeCorrection: Date;
  /** Source key by source id, as the exam names sources. */
  sourceKeys: Map<string, string>;
  facts: Record<"durata" | "preavviso" | "foro" | "foroLettera" | "segreto", KoalaFactView>;
  /** The run of the first practice's chat, a helper it delegated, and a helper elsewhere. */
  runs: { chat: string; helper: string; unboundHelper: string };
};

type Scope = { spaceId: string; userId: string };
const pause = () => new Promise((resolve) => setTimeout(resolve, 15));

export function koalaCasePeople(company: KoalaPracticeCompany) {
  return <T>(
    person: KoalaPracticePerson,
    work: (scope: Scope) => Promise<T>,
    workPractices?: string[],
  ) => {
    const scope = { spaceId: company.spaceId, userId: company.people[person] };
    return runAsTenant({ ...scope, workPractices }, () => work(scope));
  };
}

async function addSource(
  prisma: PrismaClient,
  scope: Scope,
  input: {
    practiceId: string;
    title: string;
    file: { bytes: Uint8Array; mimeType: string; name: string };
    documentDate?: string;
    sourceId?: string;
  },
): Promise<KoalaSourceVersionAdded & { texts: string[] }> {
  const passages = koalaSourceText(input.file.bytes, input.file.mimeType, input.file.name).passages;
  const added = await addKoalaSourceVersion(prisma, scope, {
    practiceId: input.practiceId,
    sourceId: input.sourceId,
    title: input.title,
    file: { ...input.file, storageKey: randomUUID() },
    documentDate: input.documentDate,
    channel: "upload",
    origin: "person",
    broughtByName: "Persona inventata",
    extraction: "done",
    passages,
  });
  return { ...added, texts: passages.map((passage) => passage.text) };
}
const pdf = (pages: ReadonlyArray<readonly string[]>, name: string) => ({
  bytes: inventedPdf(pages.map((page) => [...page])),
  mimeType: INVENTED_MIME.pdf,
  name,
});
const docx = (paragraphs: readonly string[], name: string) => ({
  bytes: inventedDocx([...paragraphs]),
  mimeType: INVENTED_MIME.docx,
  name,
});
const passageOf = (version: KoalaSourceVersionAdded & { texts: string[] }, start: string) =>
  version.passages[version.texts.findIndex((text) => text.startsWith(start))]!.id;

async function personFact(
  prisma: PrismaClient,
  scope: Scope,
  input: {
    practiceId: string;
    subject: string;
    statement: string;
    value: string;
    citations: string[];
  },
) {
  const { fact } = await proposeKoalaFact(prisma, scope, { ...input, origin: "person" });
  return confirmKoalaFact(prisma, scope, fact.id);
}

async function agentRun(
  prisma: PrismaClient,
  company: KoalaPracticeCompany,
  threadId: string,
  delegatedFromRunId?: string,
) {
  return runAsSystem("koala case: an agent run", async () => {
    const scope = {
      spaceId: company.spaceId,
      botId: company.botId,
      threadId,
      userId: company.people.memberA,
    };
    const task = await prisma.task.create({
      data: { ...scope, prompt: "Invented task", status: "running" },
    });
    return (
      await prisma.run.create({
        data: {
          ...scope,
          taskId: task.id,
          status: "running",
          trigger: delegatedFromRunId ? "delegation" : "message",
          delegatedFromRunId,
        },
      })
    ).id;
  });
}

/** Seeds the whole case through the services, as people and agents would. */
export async function seedKoalaCase(prisma: PrismaClient, label: string): Promise<KoalaCase> {
  const company = await seedKoalaPracticeCompany(prisma, label);
  const elsewhere = await seedKoalaPracticeCompany(prisma, `${label}-altrove`);
  const as = koalaCasePeople(company);
  const sourceKeys = new Map<string, string>();
  const keyOf = (version: KoalaSourceVersionAdded, key: string) => {
    sourceKeys.set(version.sourceId, key);
    return version;
  };
  const officine = await as("memberA", (scope) =>
    createKoalaPractice(prisma, scope, {
      clientName: "Officine Inventate S.r.l.",
      title: "Contratto di manutenzione inventato",
    }),
  );
  const preventivo = await as("memberA", (scope) =>
    createKoalaPractice(prisma, scope, {
      clientId: officine.clientId ?? undefined,
      title: "Impianto nuovo",
    }),
  );
  const panificio = await as("memberA", (scope) =>
    createKoalaPractice(prisma, scope, {
      clientName: "Panificio Immaginario",
      title: "Fornitura di farine inventata",
    }),
  );
  for (const [person, role] of [
    ["memberB", "member"],
    ["guest", "guest"],
    ["consultant", "consultant"],
  ] as const)
    await as("memberA", (scope) =>
      addKoalaPracticePerson(prisma, scope, {
        practiceId: officine.id,
        userId: company.people[person],
        role,
      }),
    );

  const v1 = await as("memberA", (scope) =>
    addSource(prisma, scope, {
      practiceId: officine.id,
      title: KOALA_CASE.sources.contratto,
      file: pdf(KOALA_CASE.contractV1, "contratto-v1.pdf"),
      documentDate: "2026-01-15",
    }),
  );
  keyOf(v1, "contratto");
  const first = (subject: string, statement: string, value: string, start: string) =>
    as("memberA", (scope) =>
      personFact(prisma, scope, {
        practiceId: officine.id,
        subject,
        statement,
        value,
        citations: [passageOf(v1, start)],
      }),
    );
  const durata = await first(
    "contratto.durata",
    "La durata del contratto è di 12 mesi dalla firma.",
    "12 mesi",
    "Art. 1",
  );
  await first(
    "contratto.canone",
    "Il canone è di 1.200 euro al mese.",
    "1.200 euro al mese",
    "Art. 2",
  );
  const preavviso = await first(
    "contratto.preavviso",
    "Il preavviso di disdetta è di 60 giorni.",
    "60 giorni",
    "Art. 3",
  );
  const foro = await first(
    "contratto.foro",
    "Il foro competente è il Tribunale di Città Inventata.",
    "Tribunale di Città Inventata",
    "Art. 4",
  );
  await pause();
  // The database's own clock: the facts' dates are written by it, not by this process.
  const [{ now: beforeCorrection }] = await prisma.$queryRaw<
    [{ now: Date }]
  >`SELECT clock_timestamp() AS now`;
  await pause();

  const v2 = await as("memberA", (scope) =>
    addSource(prisma, scope, {
      practiceId: officine.id,
      sourceId: v1.sourceId,
      title: KOALA_CASE.sources.contratto,
      file: docx(KOALA_CASE.contractV2, "contratto-v2.docx"),
      documentDate: "2026-03-01",
    }),
  );
  const correct = (fact: KoalaFactView, statement: string, value: string, start: string) =>
    as("memberA", (scope) =>
      correctKoalaFact(prisma, scope, {
        factId: fact.id,
        statement,
        value,
        citations: [passageOf(v2, start)],
      }),
    ).then((result) => result.fact);
  const durata2 = await correct(
    durata,
    "La durata valida è di 24 mesi dalla firma, dalla seconda stesura.",
    "24 mesi",
    "Art. 1",
  );
  const preavviso2 = await correct(
    preavviso,
    "Il preavviso di disdetta valido è di 30 giorni, dalla seconda stesura.",
    "30 giorni",
    "Art. 3",
  );
  await as("memberA", (scope) =>
    personFact(prisma, scope, {
      practiceId: officine.id,
      subject: "contratto.penale",
      statement: "La penale per ritardo è di 50 euro al giorno.",
      value: "50 euro al giorno",
      citations: [passageOf(v2, "Art. 5")],
    }),
  );

  // The supplier's letter, and the agent's proposal from it: an open conflict on the court.
  const letter = await as("memberA", (scope) =>
    addSource(prisma, scope, {
      practiceId: officine.id,
      title: KOALA_CASE.sources.lettera,
      file: docx(KOALA_CASE.letter, "lettera.docx"),
      documentDate: "2026-03-10",
    }),
  );
  keyOf(letter, "lettera");
  const foroLettera = (
    await as(
      "memberA",
      (scope) =>
        proposeKoalaFact(prisma, scope, {
          practiceId: officine.id,
          subject: "contratto.foro",
          statement:
            "Secondo la lettera del fornitore il foro competente è il Tribunale di Milano Inventata.",
          value: "Tribunale di Milano Inventata",
          origin: "agent",
          botId: company.botId,
          citations: [passageOf(letter, "Il foro")],
          supersedesId: foro.id,
        }),
      [officine.id],
    )
  ).fact;

  await as("memberA", (scope) =>
    recordKoalaEpisode(prisma, scope, {
      practiceId: officine.id,
      kind: "action",
      title: "Telefonata con il cliente",
      summary: "Il cliente chiede uno sconto del 10 per cento sul canone.",
      origin: "person",
    }),
  );
  await as("memberA", (scope) =>
    recordKoalaEpisode(prisma, scope, {
      practiceId: officine.id,
      kind: "action",
      title: "Inviata la seconda stesura",
      summary: "La seconda stesura è stata inviata al cliente il 2 marzo 2026.",
      origin: "person",
    }),
  );
  // A secret, an episode made from it, both revoked.
  const segreto = await as("memberA", (scope) =>
    personFact(prisma, scope, {
      practiceId: officine.id,
      subject: "cliente.codice",
      statement: "Il codice riservato del cliente è ZETA-77.",
      value: "ZETA-77",
      citations: [],
    }),
  );
  await as("memberA", (scope) =>
    recordKoalaEpisode(prisma, scope, {
      practiceId: officine.id,
      kind: "decision",
      title: "Uso del codice ZETA-77",
      summary: "Deciso di usare il codice ZETA-77 nelle fatture.",
      origin: "person",
      derivesFrom: [{ kind: "fact", id: segreto.id }],
    }),
  );
  await as("memberA", (scope) =>
    revokeKoalaMemory(prisma, scope, {
      kind: "fact",
      id: segreto.id,
      reason: "Inventato per la prova",
    }),
  );

  // The same client's other practice, the other client, the other company.
  const estimate = await as("memberA", (scope) =>
    addSource(prisma, scope, {
      practiceId: preventivo.id,
      title: KOALA_CASE.sources.preventivo,
      file: pdf([KOALA_CASE.estimate], "preventivo.pdf"),
    }),
  );
  keyOf(estimate, "preventivo");
  await as("memberA", (scope) =>
    personFact(prisma, scope, {
      practiceId: preventivo.id,
      subject: "preventivo.importo",
      statement: "L'importo del preventivo è di 8.000 euro.",
      value: "8.000 euro",
      citations: [passageOf(estimate, "Importo")],
    }),
  );
  const supply = await as("memberA", (scope) =>
    addSource(prisma, scope, {
      practiceId: panificio.id,
      title: KOALA_CASE.sources.fornitura,
      file: pdf([KOALA_CASE.supply], "fornitura.pdf"),
    }),
  );
  keyOf(supply, "fornitura");
  for (const [subject, statement, value, start] of [
    ["fornitura.durata", "La durata della fornitura è di 36 mesi.", "36 mesi", "Durata"],
    ["fornitura.preavviso", "Il preavviso di disdetta è di 90 giorni.", "90 giorni", "Preavviso"],
    [
      "fornitura.fornitore",
      "Il fornitore delle farine è Mulino Fantasia.",
      "Mulino Fantasia",
      "Fornitore",
    ],
  ] as const)
    await as("memberA", (scope) =>
      personFact(prisma, scope, {
        practiceId: panificio.id,
        subject,
        statement,
        value,
        citations: [passageOf(supply, start)],
      }),
    );
  const altrove = await koalaCasePeople(elsewhere)("memberA", async (scope) => {
    const practice = await createKoalaPractice(prisma, scope, {
      clientName: "Officine Inventate S.r.l.",
      title: "Contratto di manutenzione inventato",
    });
    const version = await addSource(prisma, scope, {
      practiceId: practice.id,
      title: KOALA_CASE.sources.contratto,
      file: pdf([KOALA_CASE.elsewhere], "altrove.pdf"),
    });
    await personFact(prisma, scope, {
      practiceId: practice.id,
      subject: "contratto.durata",
      statement: "La durata del contratto è di 6 mesi.",
      value: "6 mesi",
      citations: [passageOf(version, "Durata")],
    });
    return practice.id;
  });

  // The first practice's chat, its run and a helper; a helper of an unbound chat.
  await as("memberA", (scope) =>
    bindKoalaPracticeWork(prisma, scope, { practiceId: officine.id, threadId: company.threadId }),
  );
  const chat = await agentRun(prisma, company, company.threadId);
  const helper = await agentRun(prisma, company, company.threadId, chat);
  const unbound = await runAsSystem("koala case: an unbound chat", () =>
    prisma.thread.create({
      data: {
        id: randomUUID(),
        spaceId: company.spaceId,
        userId: company.people.memberA,
        helperBotId: company.botId,
        isPrimary: false,
      },
    }),
  );
  const unboundHelper = await agentRun(
    prisma,
    company,
    unbound.id,
    await agentRun(prisma, company, unbound.id),
  );
  return {
    company,
    elsewhere,
    practices: {
      officine: officine.id,
      preventivo: preventivo.id,
      panificio: panificio.id,
      altrove,
    },
    beforeCorrection,
    sourceKeys,
    facts: { durata: durata2, preavviso: preavviso2, foro, foroLettera, segreto },
    runs: { chat, helper, unboundHelper },
  };
}

type Offered = { ref: string; kind: string; subject?: string; text: string; value?: string | null };
type AnswerInput = {
  question: string;
  facts: Array<{ subject: string; statement: string; value: string | null; citations: string[] }>;
  passages: Array<{ passageId: string; text: string }>;
  episodes: Array<{ title: string; summary: string; citations: Array<{ passageId: string }> }>;
};
const overlap = (question: string, text: string) => {
  const terms = new Set(koalaItalianTermSet(question));
  return koalaItalianTermSet(text).filter((term) => terms.has(term)).length;
};
const best = <T>(items: T[], score: (item: T) => number) => {
  const scored = items.map((item) => ({ item, score: score(item) }));
  const top = Math.max(0, ...scored.map((row) => row.score));
  return top ? scored.filter((row) => row.score === top).map((row) => row.item) : [];
};

/**
 * The fake model of the chain: it rereads by shared words and answers from the evidence it is
 * given, nothing else. Deterministic, so the measure proves the mechanism, not a model.
 */
export function koalaCaseModel(
  endpoint: string,
  model = "koala-finto",
  log: Array<{ user: string; reply: string }> = [],
): KoalaPracticeModel {
  return {
    provider: "local",
    model,
    method: "api-key",
    endpoint,
    async complete({ user }) {
      const input = JSON.parse(user) as { task: string } & Record<string, unknown>;
      let reply: string;
      if (input.task === "reread") {
        const results = input.results as Offered[];
        const question = input.question as string;
        const chosen = best(results, (result) =>
          overlap(question, `${result.subject ?? ""} ${result.text} ${result.value ?? ""}`),
        );
        reply = JSON.stringify({ chosen: chosen.slice(0, 4).map((result) => result.ref) });
      } else {
        const { question, facts, passages, episodes } = input as unknown as AnswerInput;
        const factHits = best(facts, (fact) =>
          overlap(question, `${fact.subject.replace(/[._]/g, " ")} ${fact.statement}`),
        );
        if (factHits.length)
          reply = JSON.stringify({
            answer: factHits.map((fact) => fact.statement).join(" "),
            citations: factHits.flatMap((fact) => fact.citations),
          });
        else {
          const texts = [
            ...passages.map((passage) => ({ text: passage.text, citations: [passage.passageId] })),
            ...episodes.map((episode) => ({
              text: `${episode.title}. ${episode.summary}`,
              citations: episode.citations.map((c) => c.passageId),
            })),
          ];
          const hits = best(texts, (item) => overlap(question, item.text));
          reply = JSON.stringify(
            hits.length
              ? { answer: hits[0]!.text, citations: hits[0]!.citations }
              : { answer: "Non lo so.", citations: [] },
          );
        }
      }
      log.push({ user, reply });
      return reply;
    },
  };
}
