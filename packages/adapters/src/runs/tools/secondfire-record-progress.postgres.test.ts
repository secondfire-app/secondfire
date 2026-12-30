import { randomUUID } from "node:crypto";
import {
  activeRecordProgress,
  asSystem,
  createCollection,
  createDb,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
  saveCollectionRecord,
} from "@secondfire/db";
import { expect, it, vi } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import { collectionTools } from "./run-tools-collections.js";

const url = process.env.DATABASE_URL;
it.skipIf(!url || process.env.VERIFY_DATABASE !== "1")(
  "reports committed saves and archives during the actual tool, then retires a partial batch",
  async () => {
    const { prisma, pool } = createDb(url!);
    const system = asSystem(prisma);
    const actor = await runAsSystem("batch owner", () =>
      provisionMessagingIdentity(prisma, {
        provider: "fixture",
        address: `records-${randomUUID()}`,
      }),
    );
    const { userId, spaceId, threadId, botId } = actor;
    try {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      const run = await system.run.create({
        data: {
          spaceId,
          userId,
          threadId,
          botId,
          trigger: "user",
          status: "running",
          prompt: "Save rows",
          startedAt: new Date(),
          leaseFence: 5,
          leaseOwner: "worker",
          leaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });
      await runAsTenant(actor, async () => {
        const collection = await createCollection(prisma, actor, {
          name: "Samples",
          fields: [{ id: "title", name: "Title", type: "text", primary: true }],
        });
        const collectionId = collection.id;
        const old = await saveCollectionRecord(prisma, actor, {
          collectionId,
          values: { title: "Old" },
        });
        let elapsed = 0;
        vi.spyOn(performance, "now").mockImplementation(() => elapsed);
        const seen: (number | undefined)[] = [];
        const events = {
          async publishSpaceChange(_space: string, kind: string) {
            if (kind === "collections") elapsed += 500;
            if (kind === "homeProgress") {
              const batch = (await activeRecordProgress(prisma, actor, [run.id])).get(run.id);
              seen.push(batch?.done);
            }
          },
        };
        const ctx = {
          run,
          bot: { id: botId },
          deps: { prisma, events },
          privateMemberUserId: null,
          fence: run.leaseFence,
        } as unknown as RunContext;
        const call = {
          args: {
            collection_id: collectionId,
            records: [
              { values: { title: "Saved" } },
              { record_id: old.id, archived: true },
              { record_id: randomUUID(), archived: true },
            ],
          },
          effectKey: randomUUID(),
          finish: async (value: unknown) => value,
        } as unknown as ToolCall;
        await expect(collectionTools.save_collection!(ctx, call)).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
        expect(seen).toEqual([1, 2, undefined]);
        expect(await prisma.collectionRecord.count({ where: { collectionId } })).toBe(2);
        expect(
          await prisma.collectionRecord.count({ where: { collectionId, archivedAt: null } }),
        ).toBe(1);
      });
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      await system.messagingIdentity.deleteMany({ where: { userId } });
      await system.organization.deleteMany({ where: { id: spaceId } });
      await system.user.deleteMany({ where: { id: userId } });
      await prisma.$disconnect();
      await pool.end();
    }
  },
);
