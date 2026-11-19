import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { ArtifactStore } from "@rakazo/adapter-kit";
import { createBackgroundJobHandlers } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import {
  createDb,
  IsolationError,
  provisionMessagingIdentity,
  readAwaySummaryCandidates,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { seedKoalaCompanyMember } from "@rakazo/db/koala-access-fixtures-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getSpaceArtifactById } from "./content/artifacts.js";
import { querySpaceSearch } from "./content/search.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala cross-space boundaries for people and background work",
  () => {
    type Identity = Awaited<ReturnType<typeof provisionMessagingIdentity>>;
    const roles = ["member", "guest", "consultant"] as const;
    type Role = (typeof roles)[number];
    const people = new Map<Role, Actor>();
    const marker = `invented${randomUUID().replaceAll("-", "")}`;
    const fileId = randomUUID();
    const bytes = vi.fn(async () => Buffer.from(marker));
    const artifacts = { get: bytes } as unknown as ArtifactStore;
    let db: ReturnType<typeof createDb>;
    let root: string;
    let home: Identity;
    let foreign: Identity;
    let memory: MarkdownMemoryStore;
    let foreignRun: string;
    const actor = (userId: string, spaceId: string): Actor => ({
      userId,
      spaceId,
      email: `${userId}@example.test`,
      isDeploymentOwner: false,
    });
    const context = (who: Actor) => ({
      ...who,
      operationId: "synthetic",
      traceId: "synthetic",
      signal: new AbortController().signal,
    });
    const sheets = (who: Actor) =>
      createRouterClient(
        createRouter({
          prisma: db.prisma,
          env: { memorySheets: { spaceId: foreign.spaceId, directory: root } },
        } as unknown as RouterDeps),
        { context: { actor: who, sessionId: "synthetic-session" } },
      ).memorySheets;
    const foreignSummaries = () =>
      db.prisma.$queryRaw<
        { threadId: string }[]
      >`SELECT "threadId" FROM koala_chats_summaries WHERE "threadId"=${foreign.threadId}`;
    const candidates = (who: Actor) =>
      readAwaySummaryCandidates(
        db.prisma,
        who,
        { since: new Date(0), acknowledged: false },
        new Date(),
      );
    async function makeRun(identity: Identity, userId: string, trigger: string) {
      const scope = {
        spaceId: identity.spaceId,
        botId: identity.botId,
        threadId: identity.threadId,
        userId,
      };
      const task = await db.prisma.task.create({
        data: { ...scope, prompt: "Invented task", status: "waiting_input" },
      });
      return db.prisma.run.create({
        data: { ...scope, taskId: task.id, status: "waiting_input", trigger },
      });
    }
    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!);
      memory = new MarkdownMemoryStore(db.prisma);
      root = await mkdtemp(join(tmpdir(), "koala-boundaries-"));
      await writeFile(join(root, `${marker}.md`), `# ${marker}`);
      await runAsSystem("seed two invented companies", async () => {
        const identity = (label: string) =>
          provisionMessagingIdentity(db.prisma, {
            provider: "email",
            address: `${label + randomUUID()}@example.test`,
          });
        home = await identity("home");
        foreign = await identity("foreign");
        const space = await db.prisma.space.findUniqueOrThrow({ where: { id: home.spaceId } });
        for (const role of roles) {
          const userId = randomUUID();
          await db.prisma.user.create({
            data: { id: userId, name: role, email: `${userId}@example.test` },
          });
          people.set(role, actor(userId, home.spaceId));
          if (role === "consultant") {
            await db.prisma
              .$executeRaw`INSERT INTO koala_consultant_accounts ("userId") VALUES (${userId})`;
            await db.prisma
              .$executeRaw`INSERT INTO koala_consultant_assignments (id,"spaceId","consultantId","invitedByUserId") VALUES (${randomUUID()},${home.spaceId},${userId},${home.userId})`;
          } else
            await seedKoalaCompanyMember(db.prisma, {
              spaceId: home.spaceId,
              organizationId: space.organizationId,
              userId,
              role,
            });
        }
        const { userId, spaceId, botId, threadId } = foreign;
        await db.prisma.memoryDocument.create({
          data: { spaceId, userId, scope: "user", path: `${marker}.md`, content: marker },
        });
        const name = `${marker}.pdf`;
        await db.prisma.artifact.create({
          data: {
            id: fileId,
            spaceId,
            userId,
            botId,
            name,
            mimeType: "application/pdf",
            size: marker.length,
            hash: marker,
            storageKey: marker,
          },
        });
        await db.prisma.message.create({
          data: {
            threadId,
            seq: 100,
            role: "bot",
            botId,
            blocks: [
              { kind: "text", text: marker },
              {
                kind: "file",
                artifactId: fileId,
                name,
                mimeType: "application/pdf",
                size: marker.length,
              },
            ],
          },
        });
        await db.prisma.thread.update({
          where: { id: threadId },
          data: { historyCompactionSummary: marker },
        });
        foreignRun = (await makeRun(foreign, userId, "routine")).id;
      });
    });
    afterAll(async () => {
      if (db) {
        await runAsSystem("remove isolated fixture organizations and people", async () => {
          const spaceIds = [home?.spaceId, foreign?.spaceId].filter((id): id is string => !!id);
          const spaces = await db.prisma.space.findMany({
            where: { id: { in: spaceIds } },
            select: { organizationId: true },
          });
          await db.prisma.organization.deleteMany({
            where: { id: { in: spaces.map((space) => space.organizationId) } },
          });
          await db.prisma.user.deleteMany({
            where: {
              id: {
                in: [
                  ...Array.from(people.values(), (x) => x.userId),
                  home?.userId,
                  foreign?.userId,
                ].filter((id): id is string => !!id),
              },
            },
          });
        });
        await db.prisma.$disconnect();
        await db.pool.end();
      }
      if (root) await rm(root, { recursive: true, force: true });
    });
    it("finds the seeded memory, document, chat, sheets and summaries for their owner", async () => {
      const who = actor(foreign.userId, foreign.spaceId);
      const hits = await querySpaceSearch(db.prisma, who, marker);
      expect(hits.map((hit) => hit.kind)).toEqual(expect.arrayContaining(["message", "file"]));
      await runAsTenant(who, async () => {
        expect(await memory.search({ scope: "all", query: marker }, context(who))).toHaveLength(1);
        expect(await foreignSummaries()).toHaveLength(1);
        expect(await candidates(who)).toContainEqual(expect.objectContaining({ id: foreignRun }));
        expect(
          (
            await getSpaceArtifactById({ prisma: db.prisma, artifacts }, who, {
              artifactId: fileId,
            })
          ).id,
        ).toBe(fileId);
      });
      expect((await sheets(who).list({ query: marker })).sheets).toHaveLength(1);
    });
    it.each(roles)("excludes the other company's records and file bytes for a %s", async (role) => {
      const who = people.get(role)!;
      expect(await querySpaceSearch(db.prisma, who, marker)).toEqual([]);
      await runAsTenant(who, async () => {
        expect(await memory.search({ scope: "all", query: marker }, context(who))).toEqual([]);
        expect(await foreignSummaries()).toEqual([]);
        expect(await candidates(who)).not.toContainEqual(
          expect.objectContaining({ id: foreignRun }),
        );
        bytes.mockClear();
        await expect(
          getSpaceArtifactById({ prisma: db.prisma, artifacts }, who, { artifactId: fileId }),
        ).rejects.toBeInstanceOf(IsolationError);
        expect(bytes).not.toHaveBeenCalled();
      });
      await expect(sheets(who).list({ query: marker })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(sheets(who).read({ path: `${marker}.md` })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
    it.each(roles)(
      "restores the stored %s identity for scheduled work and helper runs",
      async (role) => {
        const who = people.get(role)!;
        const verify = vi.fn(async () => {
          const [session] = await db.prisma.$queryRaw<
            { space: string; person: string; privileged: boolean }[]
          >`SELECT current_setting('app.space_id') AS space,current_setting('app.user_id') AS person,app_rls_bypass() AS privileged`;
          expect(session).toEqual({ space: who.spaceId, person: who.userId, privileged: false });
          expect(await db.prisma.artifact.findUnique({ where: { id: fileId } })).toBeNull();
          expect(await db.prisma.run.findUnique({ where: { id: foreignRun } })).toBeNull();
          expect(await foreignSummaries()).toEqual([]);
        });
        const jobs = createBackgroundJobHandlers({
          prisma: db.prisma,
          workerId: "synthetic",
          events: {},
          executor: { continueRun: verify, wakeRoutine: verify },
        } as unknown as Parameters<typeof createBackgroundJobHandlers>[0]);
        const records = await runAsSystem("seed isolated job identities", async () => ({
          task: await makeRun(home, who.userId, "routine"),
          helper: await makeRun(home, who.userId, "helper"),
          routine: await db.prisma.routine.create({
            data: {
              userId: who.userId,
              spaceId: who.spaceId,
              botId: home.botId,
              name: "Invented",
              prompt: "Invented",
              crons: [],
            },
          }),
        }));
        await jobs["run.continue"]({ runId: records.task.id });
        await jobs["run.continue"]({ runId: records.helper.id });
        await jobs["routine.wakeup"]({
          routineId: records.routine.id,
          scheduledFor: new Date().toISOString(),
        });
        expect(verify).toHaveBeenCalledTimes(3);
      },
    );
  },
);
