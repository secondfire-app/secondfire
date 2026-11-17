import { clearThread, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterEach, describe, expect, it } from "vitest";
import { addScratchpadItemFromTool } from "./scratchpad-tools.js";
import { commentTicket, createTicket } from "./ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala chat-owned storage cleanup with restricted PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  afterEach(async () => {
    await fixture?.cleanup();
  });
  it.each(["clear", "delete"] as const)(
    "%s removes chat-owned data and preserves common data",
    async (action) => {
      fixture = await createKoalaUseFixture();
      await runAsSystem("exercise chat cleanup", async () => {
        const memory = new MarkdownMemoryStore(fixture.db);
        const deps = { prisma: fixture.db };
        for (const person of ["M", "automatic"] as const) {
          const run = fixture.runs[person];
          const context = {
            ...run,
            runId: run.id,
            operationId: run.id,
            traceId: run.id,
            signal: new AbortController().signal,
          };
          await memory.commit(
            {
              scope: "bot",
              botId: run.botId,
              path: "MEMORY.md",
              content: person,
              sourceRunId: run.id,
              sourceThreadId: run.threadId,
            },
            context,
          );
          await addScratchpadItemFromTool(deps, { ...context, title: person });
          const created = await createTicket(deps, { ...context, title: person });
          if (!created.ticket) throw new Error(JSON.stringify(created));
          await commentTicket(deps, { ...context, id: created.ticket.id, body: person });
        }
        const input = {
          spaceId: fixture.id("space"),
          botId: fixture.id("bot"),
          threadId: fixture.id("private"),
        };
        if (action === "clear") await clearThread(fixture.db, input);
        else await fixture.db.thread.delete({ where: { id: input.threadId } });
        expect((await fixture.db.memoryDocument.findMany()).map((row) => row.content)).toEqual([
          "automatic",
        ]);
        expect((await fixture.db.scratchpadItem.findMany()).map((row) => row.title)).toEqual([
          "automatic",
        ]);
        expect((await fixture.db.ticket.findMany()).map((row) => row.title)).toEqual(["automatic"]);
        expect((await fixture.db.ticketComment.findMany()).map((row) => row.body)).toEqual([
          "automatic",
        ]);
        const stale = fixture.runs.M;
        await expect(
          memory.commit(
            {
              scope: "bot",
              botId: stale.botId,
              path: "late.md",
              content: "Must not survive clearing",
            },
            {
              ...stale,
              runId: stale.id,
              operationId: stale.id,
              traceId: stale.id,
              signal: new AbortController().signal,
            },
          ),
        ).rejects.toThrow();
      });
    },
    120_000,
  );
});
