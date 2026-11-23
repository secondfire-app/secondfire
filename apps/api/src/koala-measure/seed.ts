import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { KoalaExamPassageRef } from "@rakazo/core";
import { koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedDocx } from "@rakazo/core/koala-sources-fixtures";
import type { PrismaClient } from "@rakazo/db";
import {
  addKoalaSourceVersion,
  confirmKoalaFact,
  correctKoalaFact,
  createKoalaChatsService,
  createKoalaPractice,
  createThreadMessage,
  proposeKoalaFact,
  recordKoalaEpisode,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import {
  seedKoalaAgentGrant,
  seedKoalaCompanyMember,
} from "@rakazo/db/koala-access-fixtures-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import type { MeasureAgent, MeasurePerson } from "./case/index.js";
import {
  MEASURE_AGENTS,
  MEASURE_CASE,
  MEASURE_PEOPLE,
  measureNoteSource,
  measurePassageMatches,
} from "./case/index.js";

/**
 * Koala fork, misura della memoria: the case loaded into a throw-away database, through the
 * same services people and agents write with (messages, memory documents, practice memory)
 * and into a throw-away folder for the sheets.
 *
 * One simplification, declared in the report: every chat belongs to the person who asks (the
 * owner, Elena), so that the product's own searches can see the whole case from one account.
 * Who said each message is kept. The measure is about finding, not about permissions: those
 * are checked apart, on the single search point, with the readers the case gives each chat.
 */
export type MeasureSeed = {
  spaceId: string;
  /** The person who asks: the owner of the invented company. */
  askerId: string;
  /** The agent whose chat a question is asked in, for the agents' history search. */
  askerBotId: string;
  askerThreadId: string;
  people: Record<MeasurePerson, string>;
  bots: Record<MeasureAgent, string>;
  practiceId: string;
  sheetsDirectory: string;
  /** From the database's own ids to the places of the case. */
  refs: {
    message: Map<string, KoalaExamPassageRef>;
    document: Map<string, string>;
    passage: Map<string, KoalaExamPassageRef>;
    fact: Map<string, KoalaExamPassageRef>;
    episode: Map<string, KoalaExamPassageRef>;
  };
};

const ASKER: MeasurePerson = "elena";
const text = (value: string) => [{ kind: "text" as const, text: value }];

async function seedPeopleAndAgents(prisma: PrismaClient, label: string) {
  const company = await seedKoalaPracticeCompany(prisma, label);
  // The company fixture gives one person with practice rights: she is the asker.
  const people = { [ASKER]: company.people.memberA } as Record<MeasurePerson, string>;
  const bots = {} as Record<MeasureAgent, string>;
  await runAsSystem("misura: persone e agenti inventati", async () => {
    for (const person of Object.keys(MEASURE_PEOPLE) as MeasurePerson[]) {
      if (person === ASKER) continue;
      const userId = randomUUID();
      await prisma.user.create({
        data: { id: userId, name: MEASURE_PEOPLE[person].name, email: `${userId}@example.test` },
      });
      await seedKoalaCompanyMember(prisma, {
        spaceId: company.spaceId,
        organizationId: company.organizationId,
        userId,
        role: "member",
      });
      people[person] = userId;
    }
    for (const [index, agent] of (Object.keys(MEASURE_AGENTS) as MeasureAgent[]).entries()) {
      if (index === 0) {
        bots[agent] = company.botId;
        continue;
      }
      const bot = await prisma.bot.create({
        data: {
          spaceId: company.spaceId,
          userId: people[ASKER],
          name: MEASURE_AGENTS[agent],
          color: "ink",
        },
      });
      await seedKoalaAgentGrant(prisma, { spaceId: company.spaceId, botId: bot.id });
      bots[agent] = bot.id;
    }
  });
  return { company, people, bots };
}

async function seedChats(
  prisma: PrismaClient,
  base: {
    spaceId: string;
    people: Record<MeasurePerson, string>;
    bots: Record<MeasureAgent, string>;
  },
) {
  const message = new Map<string, KoalaExamPassageRef>();
  const threads = new Map<string, string>();
  const koalaChats = createKoalaChatsService(prisma);
  await runAsSystem("misura: chat inventate", async () => {
    for (const chat of MEASURE_CASE.chats) {
      const owner = base.people[ASKER];
      const group =
        chat.kind === "gruppo"
          ? await prisma.chatGroup.create({
              data: {
                spaceId: base.spaceId,
                userId: owner,
                name: chat.title,
                members: { create: chat.agents.map((agent) => ({ botId: base.bots[agent] })) },
              },
            })
          : null;
      // A group's chat is a thread of the group. A chat with one agent is made by the same
      // service the app uses for «Nuova chat», so the product's reading rules see it.
      const threadId = group
        ? (
            await prisma.thread.create({
              data: { spaceId: base.spaceId, userId: owner, groupId: group.id },
              select: { id: true },
            })
          ).id
        : (
            await koalaChats.create(
              { spaceId: base.spaceId, userId: owner },
              { botId: base.bots[chat.agents[0]!], clientNonce: randomUUID() },
            )
          ).threadId;
      threads.set(chat.key, threadId);
      for (const line of chat.messages) {
        const created = await createThreadMessage(prisma, {
          threadId,
          role: line.byPerson ? "user" : "bot",
          ...(line.byPerson
            ? { authorUserId: base.people[line.who as MeasurePerson] }
            : { botId: base.bots[line.who as MeasureAgent] }),
          blocks: text(line.text),
        });
        // The invented moment of the message: searches order by it.
        await prisma.$executeRaw`UPDATE messages SET "createdAt" = ${new Date(line.at)} WHERE id = ${created.id}`;
        message.set(created.id, {
          source: `chat:${chat.key}`,
          version: 1,
          locator: `m${line.seq}`,
        });
      }
    }
  });
  return { message, threads };
}

async function seedNotes(
  prisma: PrismaClient,
  base: {
    spaceId: string;
    people: Record<MeasurePerson, string>;
    bots: Record<MeasureAgent, string>;
  },
  threads: Map<string, string>,
) {
  const document = new Map<string, string>();
  await runAsSystem("misura: appunti inventati", async () => {
    for (const note of MEASURE_CASE.notes) {
      const path =
        note.scope === "chat"
          ? `koala-use/${Buffer.from(threads.get(note.chat!)!).toString("base64url")}/MEMORY.md`
          : note.path;
      const botId = note.agent ? base.bots[note.agent] : null;
      const scope = note.agent ? "bot" : "user";
      const content = note.lines.map(([line]) => `- ${line}`).join("\n");
      // An agent may already have its (empty) notes from the moment it was made.
      const existing = await prisma.memoryDocument.findFirst({
        where: { spaceId: base.spaceId, scope, botId, path },
        select: { id: true },
      });
      const row = existing
        ? await prisma.memoryDocument.update({
            where: { id: existing.id },
            data: { content },
            select: { id: true },
          })
        : await prisma.memoryDocument.create({
            data: {
              spaceId: base.spaceId,
              userId: base.people[ASKER],
              botId,
              scope,
              path,
              content,
            },
            select: { id: true },
          });
      document.set(row.id, measureNoteSource(note));
    }
  });
  return document;
}

async function seedSheets() {
  const directory = await mkdtemp(join(tmpdir(), "koala-misura-fogli-"));
  for (const sheet of MEASURE_CASE.sheets) {
    const target = join(directory, sheet.path);
    await mkdir(dirname(target), { recursive: true });
    const header = [
      `# ${sheet.title}`,
      "",
      sheet.description,
      "",
      ...(sheet.saidBy ? [`Detto da: ${sheet.saidBy}`] : []),
      ...(sheet.saidAt ? [`Quando: ${sheet.saidAt}`] : []),
      "",
    ];
    await writeFile(target, `${header.join("\n")}\n${sheet.body}\n`);
  }
  return directory;
}

async function seedPractice(
  prisma: PrismaClient,
  scope: { spaceId: string; userId: string },
  botId: string,
) {
  const as = <T>(work: () => Promise<T>, practices?: string[]) =>
    runAsTenant({ ...scope, workPractices: practices }, work);
  const data = MEASURE_CASE.practice;
  const practice = await as(() =>
    createKoalaPractice(prisma, scope, { clientName: data.client, title: data.title }),
  );
  const passage = new Map<string, KoalaExamPassageRef>();
  /** The passage ids of a source's version, in order. */
  const passagesOf = new Map<string, string[]>();
  for (const source of data.sources) {
    let sourceId: string | undefined;
    for (const [index, version] of source.versions.entries()) {
      const file = {
        bytes: inventedDocx([...version.passages]),
        mimeType: INVENTED_MIME.docx,
        name: `${source.key}-v${index + 1}.docx`,
      };
      const passages = koalaSourceText(file.bytes, file.mimeType, file.name).passages;
      if (passages.length !== version.passages.length)
        throw new Error(`${source.key} v${index + 1}: passaggi letti diversi da quelli scritti`);
      const added = await as(() =>
        addKoalaSourceVersion(prisma, scope, {
          practiceId: practice.id,
          sourceId,
          title: source.title,
          file: { ...file, storageKey: randomUUID() },
          documentDate: version.date,
          channel: "upload",
          origin: "person",
          broughtByName: MEASURE_PEOPLE[ASKER].name,
          extraction: "done",
          passages,
        }),
      );
      sourceId = added.sourceId;
      passagesOf.set(
        `${source.key}@${index + 1}`,
        added.passages.map((item) => item.id),
      );
      for (const [position, item] of added.passages.entries())
        passage.set(item.id, {
          source: `pratica:${source.key}`,
          version: index + 1,
          locator: `passaggio ${position + 1}`,
        });
    }
  }
  const citation = ([source, version, start]: readonly [string, number, string]) => {
    const texts = data.sources.find((item) => item.key === source)!.versions[version - 1]!.passages;
    const index = texts.findIndex((line) => measurePassageMatches(line, start));
    return passagesOf.get(`${source}@${version}`)![index]!;
  };
  const fact = new Map<string, KoalaExamPassageRef>();
  const ids = new Map<string, string>();
  for (const item of data.facts) {
    const input = {
      practiceId: practice.id,
      subject: item.subject,
      statement: item.statement,
      value: item.value,
      citations: [citation(item.from)],
    };
    let id: string;
    if (item.proposedOnly) {
      // An agent's proposal nobody confirmed: it stays beside the confirmed fact.
      const confirmed = data.facts.find(
        (other) => other.subject === item.subject && !other.proposedOnly,
      );
      id = (
        await as(
          () =>
            proposeKoalaFact(prisma, scope, {
              ...input,
              origin: "agent",
              botId,
              supersedesId: confirmed ? ids.get(confirmed.label) : undefined,
            }),
          [practice.id],
        )
      ).fact.id;
    } else if (item.replaces) {
      id = (
        await as(() =>
          correctKoalaFact(prisma, scope, {
            factId: ids.get(item.replaces!)!,
            statement: item.statement,
            value: item.value,
            citations: input.citations,
          }),
        )
      ).fact.id;
    } else {
      const proposed = await as(() =>
        proposeKoalaFact(prisma, scope, { ...input, origin: "person" }),
      );
      id = (await as(() => confirmKoalaFact(prisma, scope, proposed.fact.id))).id;
    }
    ids.set(item.label, id);
    fact.set(id, { source: `fatto:${item.label}`, version: 1, locator: "fatto" });
  }
  const episode = new Map<string, KoalaExamPassageRef>();
  for (const item of data.episodes) {
    const recorded = await as(() =>
      recordKoalaEpisode(prisma, scope, {
        practiceId: practice.id,
        kind: "action",
        title: item.day,
        summary: item.text,
        origin: "person",
      }),
    );
    episode.set(recorded.id, { source: `episodio:${item.label}`, version: 1, locator: "episodio" });
  }
  return { practiceId: practice.id, passage, fact, episode };
}

/** Loads the whole case. `label` keeps two loads in one database apart. */
export async function seedMeasureCase(prisma: PrismaClient, label: string): Promise<MeasureSeed> {
  const { company, people, bots } = await seedPeopleAndAgents(prisma, label);
  const base = { spaceId: company.spaceId, people, bots };
  const chats = await seedChats(prisma, base);
  const document = await seedNotes(prisma, base, chats.threads);
  const sheetsDirectory = await seedSheets();
  const practice = await seedPractice(
    prisma,
    { spaceId: company.spaceId, userId: people[ASKER] },
    bots.acquisti,
  );
  return {
    spaceId: company.spaceId,
    askerId: people[ASKER],
    askerBotId: bots.acquisti,
    // One of her own chats with that agent: where an agent's history search starts from.
    askerThreadId: chats.threads.get("prezzi-memoria-elena")!,
    people,
    bots,
    practiceId: practice.practiceId,
    sheetsDirectory,
    refs: {
      message: chats.message,
      document,
      passage: practice.passage,
      fact: practice.fact,
      episode: practice.episode,
    },
  };
}
