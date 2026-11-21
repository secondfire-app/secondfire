/**
 * Koala fork, altro spazio (21/11/2026): one invented company space filled the way people fill
 * it (through the app's own procedures where there is one), every record carrying a marker so
 * a reply that shows any of it is caught.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";
import { koalaJohnnyPassCase, runAsSystem } from "@rakazo/db";

export type Caller = {
  rpc: <T = Record<string, unknown>>(route: string, input?: unknown) => Promise<T>;
  userId: string;
  spaceId: string;
};

/** The records of one space, by the kind of identifier that names them. */
export type Book = Record<string, string>;

const base64 = (text: string) => Buffer.from(text).toString("base64");

export async function seedSpace(caller: Caller, system: PrismaClient, marker: string) {
  const { rpc, userId, spaceId } = caller;
  const book: Book = { spaceId, userId };
  const bot = (name: string) =>
    rpc<{ id: string }>("bots/create", {
      name,
      title: "",
      description: `Descrizione ${marker}`,
      instructions: `Istruzioni ${marker}`,
      notifyOnFinish: false,
    });
  book.botId = (await bot(`Agente ${marker}`)).id;
  book.secondBotId = (await bot(`Secondo ${marker}`)).id;
  await rpc("koalaAccess/grantSet", { botId: book.botId, recipient: "everyone", level: "full" });
  book.groupId = (
    await rpc<{ id: string }>("groups/create", {
      name: `Gruppo ${marker}`,
      botIds: [book.botId, book.secondBotId],
    })
  ).id;
  const main = await system.thread.findUniqueOrThrow({ where: { primaryBotId: book.botId } });
  book.mainThreadId = main.id;
  const chat = await rpc<{ threadId: string }>("koalaChats/create", {
    botId: book.botId,
    clientNonce: randomUUID(),
  });
  book.threadId = chat.threadId;
  await rpc("koalaChats/rename", { threadId: book.threadId, title: `Chat privata ${marker}` });
  book.artifactId = (
    await rpc<{ id: string }>("artifacts/create", {
      botId: book.botId,
      threadId: book.threadId,
      name: `${marker}.txt`,
      mimeType: "text/plain",
      contentBase64: base64(`Contenuto del file ${marker}`),
    })
  ).id;
  book.artifactBase64 = base64(`Contenuto del file ${marker}`);
  // A file's versions are listed by the identifier of any one of them.
  book.familyId = book.artifactId;
  // The agent's computer is on and holds a file with the marker, so its files, screen and
  // terminal are real content of this space.
  book.computerPath = `${marker}.txt`;
  await rpc("computer/boot", { botId: book.botId });
  const control = await rpc<{ leaseId: string }>("computer/takeover", { botId: book.botId });
  await rpc("computer/uploadFile", {
    botId: book.botId,
    path: book.computerPath,
    contentBase64: base64(`File del computer ${marker}`),
  });
  const onComputer = await rpc<{ content: string }>("computer/readFile", {
    botId: book.botId,
    path: book.computerPath,
  });
  if (!onComputer.content.includes(marker)) throw new Error("the computer file was not written");
  await rpc("computer/release", { botId: book.botId, leaseId: control.leaseId });
  const send = async (input: Record<string, unknown>) => {
    const sent = await rpc<{ runId: string; seq: number }>("threads/send", {
      ...input,
      clientNonce: randomUUID(),
    });
    const run = await system.run.findUniqueOrThrow({ where: { id: sent.runId } });
    const message = await system.message.findUniqueOrThrow({
      where: { threadId_seq: { threadId: run.threadId, seq: sent.seq } },
    });
    return { runId: run.id, threadId: run.threadId, messageId: message.id };
  };
  const privateSend = await send({
    botId: book.botId,
    threadId: book.threadId,
    text: `Messaggio privato ${marker}`,
    artifactIds: [book.artifactId],
  });
  if (privateSend.threadId !== book.threadId) throw new Error("the private message left its chat");
  book.messageId = privateSend.messageId;
  book.runId = privateSend.runId;
  book.mainMessageId = (
    await send({ botId: book.botId, text: `Messaggio principale ${marker}` })
  ).messageId;
  book.documentId = (
    await system.memoryDocument.create({
      data: {
        spaceId,
        userId,
        botId: book.botId,
        scope: "bot",
        path: `${marker}.md`,
        content: `Memoria ${marker}`,
      },
    })
  ).id;
  book.itemId = (
    await rpc<{ id: string }>("scratchpad/create", {
      botId: book.botId,
      title: `Lavoro ${marker}`,
      notes: `Note ${marker}`,
    })
  ).id;
  book.routineId = (
    await rpc<{ id: string }>("routines/create", {
      botId: book.botId,
      name: `Routine ${marker}`,
      prompt: `Compito ${marker}`,
      crons: ["0 9 * * 1"],
      timezone: "UTC",
      notify: false,
      active: false,
    })
  ).id;
  book.taughtSkillId = (
    await system.taughtSkill.create({
      data: {
        spaceId,
        botId: book.botId,
        userId,
        name: `Abilità ${marker}`,
        goal: `Scopo ${marker}`,
        status: "saved",
        playbook: {
          whenToUse: marker,
          inputs: [marker],
          steps: [marker],
          howToCheck: marker,
          whatToReturn: marker,
          approvalBoundaries: marker,
          failureHandling: marker,
        },
        recording: { events: [], snapshots: [] },
      },
    })
  ).id;
  book.agentSkillId = (
    await rpc<{ id: string }>("agentSkills/create", {
      name: `ricetta-${marker}`,
      description: `Ricetta ${marker}`,
      body: `1. ${marker}`,
    })
  ).id;
  book.pageId = (
    await system.page.create({
      data: {
        spaceId,
        userId,
        botId: book.botId,
        title: `Pagina ${marker}`,
        versions: {
          create: { version: 1, title: `Pagina ${marker}`, source: `# ${marker}`, code: "" },
        },
      },
    })
  ).id;
  const check = await rpc<{ check: { id: string } }>("koalaChecks/create", {
    botId: book.botId,
    situation: `Situazione ${marker}`,
    expectedRule: `Regola ${marker}`,
    sourceMessageId: book.messageId,
  });
  book.checkId = check.check.id;
  const practice = await rpc<{ practice: { id: string; clientId: string } }>("practices/create", {
    title: `Pratica ${marker}`,
    clientName: `Cliente ${marker}`,
  });
  book.practiceId = practice.practice.id;
  book.clientId = practice.practice.clientId;
  book.sourceBase64 = base64(`Fonte della pratica ${marker}. Seconda frase ${marker}.`);
  const source = await rpc<{ sourceId: string; versionId: string }>("practiceSources/add", {
    practiceId: book.practiceId,
    fileName: `${marker}.txt`,
    mimeType: "text/plain",
    contentBase64: book.sourceBase64,
  });
  book.sourceId = source.sourceId;
  book.sourceVersionId = source.versionId;
  const passages = await rpc<{ passages: Array<{ passageId?: string; id?: string }> }>(
    "practiceSources/passages",
    { versionId: book.sourceVersionId },
  );
  const passage = passages.passages[0];
  if (passage) book.passageId = passage.passageId ?? passage.id!;
  book.factId = (
    await rpc<{ fact: { id: string } }>("practiceFacts/propose", {
      practiceId: book.practiceId,
      subject: "invented.subject",
      statement: `Fatto ${marker}`,
    })
  ).fact.id;
  book.episodeId = (
    await rpc<{ episode: { id: string } }>("practiceEpisodes/record", {
      practiceId: book.practiceId,
      kind: "decision",
      title: `Decisione ${marker}`,
      summary: `Riassunto ${marker}`,
    })
  ).episode.id;
  book.teamId = (
    await rpc<{ id: string }>("koalaAccess/teamSave", { name: `Squadra ${marker}` })
  ).id;
  book.johnnyCaseId = (
    await runAsSystem("seed an invented Johnny case", () =>
      koalaJohnnyPassCase(
        system,
        { spaceId, userId },
        {
          kind: "mention",
          chatThreadId: book.threadId,
          chatBotId: book.botId,
          summary: `Caso ${marker}`,
          checked: `Controllato ${marker}`,
        },
      ),
    )
  ).id;
  return book;
}
