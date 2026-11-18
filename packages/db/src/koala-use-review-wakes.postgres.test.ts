import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createKoalaUseFixture } from "./koala-use.test-support.js";
import { koalaUseOrigin } from "./koala-use-origin.js";
import { koalaUseRecordWakeSource } from "./koala-use-wakes.js";
import { runAsSystem } from "./database/row-security.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: all wake triggers preserve the human/automatic boundary", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  const personal = [
    "user",
    "resume",
    "reaction",
    "follow_up",
    "call_end",
    "skill",
    "cloud_agent",
    "purchase",
    "media",
  ];
  const derived = ["call_end", "media", "purchase", "cloud_agent"];
  const automatic = [
    "routine",
    "spawn",
    "bot_message",
    "webhook",
    "messaging",
    "created",
    "tickets",
    "helper",
    "helper_result",
  ];
  it.each([...personal, ...automatic])(
    "%s requires a valid human source to inherit private memory",
    async (trigger) => {
      await runAsSystem("review all source types", async () => {
        const parent = await f.db.run.findUniqueOrThrow({ where: { id: f.runs.M.id } });
        const run = await f.db.run.create({
          data: {
            spaceId: parent.spaceId,
            userId: parent.userId,
            botId: parent.botId,
            threadId: automatic.includes(trigger) ? f.id("primary") : parent.threadId,
            taskId: parent.taskId,
            status: "queued",
            trigger,
            sourceMessageId: derived.includes(trigger) ? null : parent.sourceMessageId,
          },
        });
        if (derived.includes(trigger))
          await koalaUseRecordWakeSource(f.db, run.id, run, { runId: parent.id });
        const context = { ...run, runId: run.id };
        expect((await koalaUseOrigin(f.db, context))?.personal).toBe(personal.includes(trigger));
        const child = await f.db.run.create({
          data: {
            spaceId: run.spaceId,
            userId: run.userId,
            botId: run.botId,
            threadId: run.threadId,
            taskId: run.taskId,
            status: "queued",
            trigger: "media",
          },
        });
        await koalaUseRecordWakeSource(f.db, child.id, child, { runId: run.id });
        const provenance = () => f.db.$queryRaw<Array<{ sourceMessageId: string }>>`
          SELECT "sourceMessageId" FROM koala_use_wake_origins WHERE "runId"=${child.id}`;
        expect(await provenance()).toEqual(
          personal.includes(trigger) ? [{ sourceMessageId: parent.sourceMessageId }] : [],
        );
        if (derived.includes(trigger))
          await f.db
            .$queryRaw`UPDATE koala_use_wake_origins SET "sourceMessageId"=NULL WHERE "runId"=${run.id}`;
        else await f.db.run.update({ where: { id: run.id }, data: { sourceMessageId: null } });
        expect((await koalaUseOrigin(f.db, context))?.personal).toBe(false);
        await f.db.$queryRaw`DELETE FROM koala_use_wake_origins WHERE "runId"=${child.id}`;
        await koalaUseRecordWakeSource(f.db, child.id, child, { runId: run.id });
        expect(await provenance()).toEqual([]);
      });
    },
  );
  it("rejects a parent from a different person, chat, agent or company", async () =>
    runAsSystem("review provenance mismatch", async () => {
      const parent = await f.db.run.findUniqueOrThrow({ where: { id: f.runs.M.id } });
      const child = await f.db.run.create({
        data: {
          spaceId: parent.spaceId,
          userId: parent.userId,
          botId: parent.botId,
          threadId: parent.threadId,
          taskId: parent.taskId,
          status: "queued",
          trigger: "media",
        },
      });
      for (const key of ["userId", "threadId", "botId", "spaceId"] as const) {
        await koalaUseRecordWakeSource(
          f.db,
          child.id,
          { ...parent, [key]: f.id("unrelated") },
          { runId: parent.id },
        );
        expect(
          await f.db.$queryRaw`SELECT * FROM koala_use_wake_origins WHERE "runId"=${child.id}`,
        ).toEqual([]);
      }
    }));
  it("migrates inherited sources twice without changing original replies and revokes deleted anchors", async () =>
    runAsSystem("review wake provenance migration", async () => {
      const parent = await f.db.run.findUniqueOrThrow({ where: { id: f.runs.M.id } });
      const child = await f.db.run.create({
        data: {
          spaceId: parent.spaceId,
          userId: parent.userId,
          botId: parent.botId,
          threadId: parent.threadId,
          taskId: parent.taskId,
          status: "queued",
          trigger: "media",
          sourceMessageId: parent.sourceMessageId,
        },
      });
      const migration = await readFile(
        new URL(
          "../prisma/migrations/29990118150000_koala_use_wake_origins/migration.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await f.owner.query(migration);
      await f.owner.query(migration);
      expect(
        (await f.db.run.findUniqueOrThrow({ where: { id: child.id } })).sourceMessageId,
      ).toBeNull();
      expect((await f.db.run.findUniqueOrThrow({ where: { id: parent.id } })).sourceMessageId).toBe(
        parent.sourceMessageId,
      );
      expect(await koalaUseOrigin(f.db, { ...child, runId: child.id })).toMatchObject({
        personal: true,
      });
      await f.db.message.delete({ where: { id: parent.sourceMessageId! } });
      expect(await koalaUseOrigin(f.db, { ...child, runId: child.id })).toMatchObject({
        personal: false,
      });
      await expect(koalaUseOrigin(f.db, { ...child, runId: child.id }, true)).rejects.toThrow(
        "Resource not found",
      );
    }));
});
