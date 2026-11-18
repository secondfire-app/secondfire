import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { clearThread, runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterEach, describe, expect, it } from "vitest";
import { addScratchpadItemFromTool } from "./tasks/scratchpad-tools.js";
import { commentTicket, createTicket } from "./tasks/ticket-tools.js";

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
  it("applies every origin migration twice without reclassifying existing records", async () => {
    fixture = await createKoalaUseFixture();
    const ids = {
      memory: fixture.id("legacy-memory"),
      note: fixture.id("legacy-note"),
      ticket: fixture.id("legacy-ticket"),
      comment: fixture.id("legacy-comment"),
    };
    await runAsSystem("seed existing common records without origin metadata", async () => {
      const data = {
        spaceId: fixture.id("space"),
        userId: fixture.id("M"),
        botId: fixture.id("bot"),
      };
      await fixture.db.memoryDocument.create({
        data: {
          ...data,
          id: ids.memory,
          scope: "bot",
          path: "legacy.md",
          content: "Existing memory",
        },
      });
      await fixture.db.scratchpadItem.create({
        data: { ...data, id: ids.note, title: "Existing note" },
      });
      const board = await fixture.db.board.create({ data: { spaceId: data.spaceId } });
      await fixture.db.ticket.create({
        data: {
          id: ids.ticket,
          spaceId: data.spaceId,
          boardId: board.id,
          number: 1,
          createdByUserId: data.userId,
          title: "Existing ticket",
        },
      });
      await fixture.db.ticketComment.create({
        data: {
          id: ids.comment,
          spaceId: data.spaceId,
          ticketId: ids.ticket,
          authorUserId: data.userId,
          body: "Existing comment",
        },
      });
    });
    const folder = fileURLToPath(new URL("../../db/prisma/migrations/", import.meta.url));
    const migrations = (await readdir(folder))
      .filter((name) => name.startsWith("2999") && name.includes("_koala_use_"))
      .sort();
    expect(migrations.length).toBeGreaterThanOrEqual(8);
    for (let pass = 0; pass < 2; pass++) {
      for (const migration of migrations)
        await fixture.owner.query(await readFile(`${folder}/${migration}/migration.sql`, "utf8"));
      for (const person of ["M", "N", "T", "A", "L"]) {
        const rows = await runAsTenant(
          { spaceId: fixture.id("space"), userId: fixture.id(person) },
          async () => ({
            memory: await fixture.db.memoryDocument.findUnique({ where: { id: ids.memory } }),
            note: await fixture.db.scratchpadItem.findUnique({ where: { id: ids.note } }),
            ticket: await fixture.db.ticket.findUnique({ where: { id: ids.ticket } }),
            comment: await fixture.db.ticketComment.findUnique({ where: { id: ids.comment } }),
          }),
        );
        expect(rows.memory?.content).toBe("Existing memory");
        expect(rows.note?.title).toBe("Existing note");
        expect(rows.ticket?.title).toBe("Existing ticket");
        expect(rows.comment?.body).toBe("Existing comment");
      }
      expect(
        (
          await fixture.owner.query(
            'SELECT count(*)::int AS count FROM koala_use_origins WHERE "itemId"=ANY($1::text[])',
            [Object.values(ids)],
          )
        ).rows[0].count,
      ).toBe(0);
    }
  }, 120_000);
});
