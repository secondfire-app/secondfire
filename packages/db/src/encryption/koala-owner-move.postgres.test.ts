import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { koalaLoadChatSummaries } from "../koala-chats-summaries.js";
import { removeSpaceMember } from "../spaces/space-members.js";
import { LocalKeyProvider, masterKeysFromEnv } from "./content-keys.js";
import { koalaKeepSealedThroughOwnerMove } from "./koala-owner-move.js";

const suite = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
const master = { id: "koala-owner-move", key: randomBytes(32) };

/**
 * Koala fork, collaudo 21/11/2026: content sealed with its row's owner in the AAD (a chat's
 * history summary, a meeting's link) could not be read once the original moved the row to another
 * person, the same family as the owner's «Encrypted content could not be decrypted» of 20/11.
 * Encryption on, separate clients for separate processes, restricted login. Invented data only.
 */
suite("Koala sealed content through an owner move (PostgreSQL)", () => {
  const clients: Array<ReturnType<typeof createDb>> = [];
  const client = () => {
    const db = createDb(process.env.DATABASE_URL!, {
      keyProvider: new LocalKeyProvider([master, ...masterKeysFromEnv()]),
      encryptContent: true,
    });
    clients.push(db);
    return db.prisma;
  };
  const organizationId = randomUUID();
  const spaceId = randomUUID();
  const owner = randomUUID();
  const member = randomUUID();
  const botId = randomUUID();
  const threadId = randomUUID();
  const meetingId = randomUUID();
  let prisma: PrismaClient;

  // Koala keeps a chat's summary in koala_chats_summaries, sealed at the Thread location.
  const storedSummary = async (db: PrismaClient) =>
    runAsSystem("test: read the summary", async () => {
      const [row] = await db.$queryRaw<Array<{ summary: string | null }>>`
        SELECT COALESCE(s.summary, t."historyCompactionSummary") AS summary
        FROM threads t LEFT JOIN koala_chats_summaries s ON s."threadId" = t.id
        WHERE t.id = ${threadId}`;
      return row?.summary ?? null;
    });
  const summary = (db: PrismaClient) =>
    runAsSystem("test: open the summary", async () => {
      const { userId } = await db.thread.findUniqueOrThrow({
        where: { id: threadId },
        select: { userId: true },
      });
      const [opened] = await koalaLoadChatSummaries(db, [{ id: threadId }]);
      return { userId, historyCompactionSummary: opened?.historyCompactionSummary ?? null };
    });

  beforeAll(async () => {
    prisma = client();
    await runAsSystem("test fixture: an invented company", async () => {
      for (const id of [owner, member])
        await prisma.user.create({ data: { id, name: id, email: `${id}@example.test` } });
      await prisma.organization.create({
        data: {
          id: organizationId,
          slug: organizationId,
          name: "Ferramenta Lucciola",
          createdAt: new Date(),
        },
      });
      await prisma.space.create({ data: { id: spaceId, organizationId, name: "Prova" } });
      for (const [userId, role] of [
        [owner, "owner"],
        [member, "member"],
      ] as const) {
        await prisma.member.create({
          data: { id: randomUUID(), organizationId, userId, role, createdAt: new Date() },
        });
        await prisma.spaceMember.create({
          data: { id: randomUUID(), spaceId, organizationId, userId, role, createdAt: new Date() },
        });
      }
      await prisma.bot.create({
        data: { id: botId, spaceId, userId: member, name: "Agente inventato", color: "#14b8a6" },
      });
      await prisma.thread.create({ data: { id: threadId, spaceId, userId: member, botId } });
      await prisma.thread.update({
        where: { id: threadId },
        data: { historyCompactionSummary: "Riassunto inventato della chat del membro." },
      });
    });
  });

  afterAll(async () => {
    try {
      await runAsSystem("test cleanup", async () => {
        await prisma.organization.deleteMany({ where: { id: organizationId } });
        await prisma.user.deleteMany({ where: { id: { in: [owner, member] } } });
      });
    } finally {
      for (const db of clients) {
        await db.prisma.$disconnect();
        await db.pool.end();
      }
    }
  });

  it("keeps a removed member's chat summary readable by the owner who receives the chat", async () => {
    expect(await storedSummary(prisma)).toMatch(/^rkz1:/);
    // Another process read the chat first and remembers its owner for an hour.
    const worker = client();
    expect((await summary(worker)).historyCompactionSummary).toBe(
      "Riassunto inventato della chat del membro.",
    );

    await removeSpaceMember(prisma, { spaceId, userId: owner, memberUserId: member });

    // A process that never saw the chat reads it as the owner's now.
    const fresh = client();
    expect(await summary(fresh)).toEqual({
      userId: owner,
      historyCompactionSummary: "Riassunto inventato della chat del membro.",
    });
    expect(await storedSummary(fresh)).toMatch(/^rkz1:/);

    // The other process compacts the history again: it seals for the chat's owner of now, not
    // the one it remembered.
    await runAsSystem("test: a later compaction elsewhere", () =>
      worker.thread.update({
        where: { id: threadId },
        data: { historyCompactionSummary: "Riassunto inventato, compattato dopo." },
      }),
    );
    expect((await summary(client())).historyCompactionSummary).toBe(
      "Riassunto inventato, compattato dopo.",
    );
  });

  it("keeps a meeting's sealed link readable when the meeting passes to another person", async () => {
    await runAsSystem("test fixture: an invented meeting", () =>
      prisma.meetingSession.create({
        data: {
          id: meetingId,
          spaceId,
          userId: owner,
          botId,
          provider: "invented",
          platform: "invented",
          status: "scheduled",
          meetingUrl: "https://meet.example.test/riunione-inventata",
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      }),
    );
    await runAsSystem("test: the meeting passes to another person", () =>
      prisma.$transaction((tx) =>
        koalaKeepSealedThroughOwnerMove(tx, "MeetingSession", [meetingId], () =>
          tx.meetingSession.update({ where: { id: meetingId }, data: { userId: member } }),
        ),
      ),
    );
    const read = await runAsSystem("test: open the meeting", () =>
      client().meetingSession.findUniqueOrThrow({
        where: { id: meetingId },
        select: { userId: true, meetingUrl: true },
      }),
    );
    expect(read).toEqual({
      userId: member,
      meetingUrl: "https://meet.example.test/riunione-inventata",
    });
  });
});
