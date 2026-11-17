import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createKoalaUseFixture } from "./koala-use.test-support.js";
import { koalaUseOrigin } from "./koala-use-origin.js";
import { koalaUseWakeSource } from "./koala-use-wakes.js";
import { runAsSystem } from "./row-security.js";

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
            sourceMessageId: parent.sourceMessageId,
          },
        });
        const context = { ...run, runId: run.id };
        expect((await koalaUseOrigin(f.db, context))?.personal).toBe(personal.includes(trigger));
        expect(await koalaUseWakeSource(f.db, run, { runId: run.id })).toBe(
          personal.includes(trigger) ? parent.sourceMessageId : null,
        );
        await f.db.run.update({ where: { id: run.id }, data: { sourceMessageId: null } });
        expect((await koalaUseOrigin(f.db, context))?.personal).toBe(false);
        expect(await koalaUseWakeSource(f.db, run, { runId: run.id })).toBeNull();
      });
    },
  );
  it("rejects a parent from a different person, chat, agent or company", async () =>
    runAsSystem("review provenance mismatch", async () => {
      for (const key of ["userId", "threadId", "botId", "spaceId"] as const) {
        expect(
          await koalaUseWakeSource(
            f.db,
            { ...f.runs.M, [key]: f.id("unrelated") },
            { runId: f.runs.M.id },
          ),
        ).toBeNull();
      }
    }));
});
