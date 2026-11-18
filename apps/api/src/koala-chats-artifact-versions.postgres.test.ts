import { randomUUID } from "node:crypto";
import type { ArtifactStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import {
  asSystem,
  createDb,
  createKoalaChatsService,
  IsolationError,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOwnedArtifact, listArtifactVersions } from "./content/artifacts.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("Koala artifact versions stay in their conversation", () => {
  let db: ReturnType<typeof createDb>;
  let actors: Actor[];
  let botId: string;
  let primary: string;
  let groupId: string;
  let groupThread: string;
  let privateThreads: string[];
  const spaceId = randomUUID();
  const artifacts = {
    put: async () => ({ id: randomUUID() }),
    remove: async () => {},
  } as unknown as ArtifactStore;
  const upload = (
    person: number,
    threadId: string,
    name: string,
    group?: string,
    clientNonce?: string,
  ) =>
    runAsTenant(actors[person]!, () =>
      createOwnedArtifact({ prisma: db.prisma, artifacts }, actors[person]!, {
        botId,
        threadId,
        groupId: group,
        clientNonce,
        name,
        mimeType: "text/plain",
        contentBase64: Buffer.from("Invented content").toString("base64"),
      }),
    );
  const versions = (person: number, familyId: string) =>
    runAsTenant(actors[person]!, () =>
      listArtifactVersions({ prisma: db.prisma }, actors[person]!, { familyId }),
    );

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    const system = asSystem(db.prisma);
    actors = [0, 1].map(() => ({
      spaceId,
      userId: randomUUID(),
      email: `${randomUUID()}@example.test`,
      isDeploymentOwner: false,
    }));
    await system.organization.create({
      data: { id: spaceId, name: "Version fixture", slug: spaceId, createdAt: new Date() },
    });
    await system.space.create({ data: { id: spaceId, organizationId: spaceId, name: "Fixture" } });
    for (const [index, actor] of actors.entries()) {
      await system.user.create({
        data: { id: actor.userId, name: `Person ${index}`, email: actor.email },
      });
      const role = index === 0 ? "owner" : "admin";
      await system.member.create({
        data: {
          id: randomUUID(),
          organizationId: spaceId,
          userId: actor.userId,
          role,
          createdAt: new Date(),
        },
      });
      await system.spaceMember.create({
        data: {
          id: randomUUID(),
          organizationId: spaceId,
          spaceId,
          userId: actor.userId,
          role,
          createdAt: new Date(),
        },
      });
    }
    await system.$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId") VALUES (${spaceId},${actors[1]!.userId})`;
    const bot = await system.bot.create({
      data: { spaceId, userId: actors[0]!.userId, name: "File fixture", color: "blue" },
    });
    botId = bot.id;
    primary = (
      await system.thread.create({
        data: { spaceId, userId: actors[0]!.userId, botId },
      })
    ).id;
    const group = await system.chatGroup.create({
      data: {
        spaceId,
        userId: actors[0]!.userId,
        name: "Shared group",
        members: { create: { botId } },
        thread: { create: { spaceId, userId: actors[0]!.userId } },
      },
      include: { thread: true },
    });
    groupId = group.id;
    groupThread = group.thread!.id;
    privateThreads = await Promise.all(
      actors.map(
        async (actor) =>
          (
            await createKoalaChatsService(db.prisma).create(actor, {
              botId,
              clientNonce: randomUUID(),
            })
          ).threadId,
      ),
    );
  });

  afterAll(async () => {
    if (!db) return;
    await asSystem(db.prisma).organization.deleteMany({ where: { id: spaceId } });
    await asSystem(db.prisma).user.deleteMany({
      where: { id: { in: actors.map((a) => a.userId) } },
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  it.each(["primary", "group", "personal"])(
    "keeps two uploads as versions in the same %s chat",
    async (kind) => {
      const thread =
        kind === "primary" ? primary : kind === "group" ? groupThread : privateThreads[0]!;
      const first = await upload(0, thread, `${kind}.txt`, kind === "group" ? groupId : undefined);
      const second = await upload(0, thread, `${kind}.txt`, kind === "group" ? groupId : undefined);
      expect(second.version).toBe(2);
      expect((await versions(0, first.id)).map((row) => row.id)).toEqual([second.id, first.id]);
    },
  );

  it("separates two people's private files and never lists the other person's versions", async () => {
    const first = await upload(0, privateThreads[0]!, "private.txt");
    const other = await upload(1, privateThreads[1]!, "private.txt");
    expect(other.version).toBe(1);
    expect((await versions(0, first.id)).map((row) => row.id)).toEqual([first.id]);
    expect((await versions(1, other.id)).map((row) => row.id)).toEqual([other.id]);
    await expect(versions(1, first.id)).rejects.toBeInstanceOf(IsolationError);
    await expect(versions(0, other.id)).rejects.toBeInstanceOf(IsolationError);
  });

  it("refuses an upload nonce reused in another readable personal chat", async () => {
    const other = await createKoalaChatsService(db.prisma).create(actors[0]!, {
      botId,
      clientNonce: randomUUID(),
    });
    const first = await upload(0, privateThreads[0]!, "nonce.txt", undefined, "same-request");
    await expect(
      upload(0, privateThreads[0]!, "nonce.txt", undefined, "same-request"),
    ).resolves.toMatchObject({ id: first.id });
    await expect(
      upload(0, other.threadId, "nonce.txt", undefined, "same-request"),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("keeps one group family when different member agents receive concurrent uploads", async () => {
    const system = asSystem(db.prisma);
    const otherBot = await system.bot.create({
      data: { spaceId, userId: actors[0]!.userId, name: "Other group agent", color: "green" },
    });
    await system.chatGroupMember.create({ data: { groupId, botId: otherBot.id } });
    const files = await Promise.all(
      [botId, otherBot.id].map((member) =>
        runAsTenant(actors[0]!, () =>
          createOwnedArtifact({ prisma: db.prisma, artifacts }, actors[0]!, {
            botId: member,
            groupId,
            threadId: groupThread,
            name: "group-agents.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("Invented group content").toString("base64"),
          }),
        ),
      ),
    );
    expect(files.map((row) => row.version).sort()).toEqual([1, 2]);
    expect((await versions(0, files[0]!.id)).map((row) => row.id).sort()).toEqual(
      files.map((row) => row.id).sort(),
    );
  });

  it("revokes every shared version while keeping another readable chat's family separate", async () => {
    const threadId = privateThreads[0]!;
    const service = createKoalaChatsService(db.prisma);
    const first = await upload(0, threadId, "shared.txt");
    await service.setSharing(actors[0]!, {
      threadId,
      version: 0,
      readdUserIds: [],
      preview: false,
      recipients: [{ kind: "user", id: actors[1]!.userId }],
    });
    const second = await upload(1, threadId, "shared.txt");
    expect((await versions(1, first.id)).map((row) => row.id)).toEqual([second.id, first.id]);
    const separate = await upload(1, privateThreads[1]!, "shared.txt");
    expect(separate.version).toBe(1);
    await service.setSharing(actors[0]!, {
      threadId,
      version: 1,
      readdUserIds: [],
      preview: false,
      recipients: [],
    });
    await expect(versions(1, first.id)).rejects.toBeInstanceOf(IsolationError);
    await expect(versions(1, second.id)).rejects.toBeInstanceOf(IsolationError);
    expect((await versions(1, separate.id)).map((row) => row.id)).toEqual([separate.id]);
  });
});
