import { readFile } from "node:fs/promises";
import { clearThread, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterEach, describe, expect, it } from "vitest";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import { historyMyChatsAllowed, memoryTools } from "./runs/tools/run-tools-memory.js";
import { createTicket } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: lifetime and automatic history", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const worker = <T>(action: () => Promise<T>) => runAsSystem("review private lifetimes", action);
  afterEach(async () => {
    await f?.cleanup();
  });
  it.each(["space", "organization"] as const)(
    "does not enqueue into a deleted %s",
    async (model) => {
      f = await createKoalaUseFixture();
      await worker(async () => {
        await createTicket(
          { prisma: f.db },
          { ...f.runs.M, runId: f.runs.M.id, title: "Private deletion fixture" },
        );
        if (model === "space") await f.db.space.delete({ where: { id: f.id("space") } });
        else await f.db.organization.delete({ where: { id: f.id("space") } });
      });
    },
    120_000,
  );
  it("never makes a private ticket common when its agent is deleted", async () => {
    f = await createKoalaUseFixture();
    await worker(async () => {
      const ticket = (
        await createTicket(
          { prisma: f.db },
          { ...f.runs.M, runId: f.runs.M.id, title: "Private ticket survives no leak" },
        )
      ).ticket!;
      await f.db.bot.delete({ where: { id: f.id("bot") } });
      const remaining = await f.db.ticket.findUnique({ where: { id: ticket.id } });
      const origin = await f.owner.query(
        'SELECT "chatScoped" FROM koala_use_origins WHERE kind=\'ticket\' AND "itemId"=$1',
        [ticket.id],
      );
      expect(remaining === null || origin.rows[0]?.chatScoped === true).toBe(true);
    });
  }, 120_000);
  it("keeps an attachment bound to another chat after clearing its first chat", async () => {
    f = await createKoalaUseFixture();
    const migration = await readFile(
      new URL(
        "../../db/prisma/migrations/29990118100000_koala_use_resource_lifetime/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await f.owner.query(migration);
    await f.owner.query(migration);
    await worker(async () => {
      const artifact = await f.db.artifact.create({
        data: {
          id: f.id("attachment"),
          spaceId: f.id("space"),
          userId: f.id("M"),
          botId: f.id("bot"),
          runId: f.runs.M.id,
          name: "Two chats.txt",
          mimeType: "text/plain",
          size: 20,
          hash: "invented",
          storageKey: "invented-two-chats",
        },
      });
      await f.owner.query(
        'INSERT INTO koala_chats_artifacts ("threadId","artifactId") VALUES ($1,$3),($2,$3)',
        [f.runs.M.threadId, f.runs.M2.threadId, artifact.id],
      );
      await clearThread(f.db, f.runs.M);
      expect(await f.db.artifact.findUnique({ where: { id: artifact.id } })).not.toBeNull();
      const origin = await f.owner.query(
        'SELECT "removedAt","sourceThreadId","chatScoped" FROM koala_use_origins WHERE kind=\'artifact\' AND "itemId"=$1',
        [artifact.id],
      );
      expect(origin.rows[0]).toMatchObject({
        removedAt: null,
        sourceThreadId: f.runs.M2.threadId,
        chatScoped: true,
      });
      await clearThread(f.db, f.runs.M2);
      expect(await f.db.artifact.findUnique({ where: { id: artifact.id } })).toBeNull();
    });
  }, 120_000);
  it.each(["read_history", "search_history"])(
    "%s in an automatic run cannot read the creator's private chat",
    async (name) => {
      f = await createKoalaUseFixture();
      await worker(async () => {
        const message = await f.db.message.create({
          data: {
            threadId: f.runs.M.threadId,
            seq: 99,
            role: "user",
            authorUserId: f.id("M"),
            blocks: [{ kind: "text", text: "private-lifetime-secret" }],
          },
        });
        const run = f.runs.automatic;
        const allowed = historyMyChatsAllowed(run, null, false);
        expect(allowed).toBe(false);
        const ctx = {
          deps: { prisma: f.db },
          run,
          source: { myChatsAllowed: allowed },
          trust: { receivedOutsideMessage: async () => false },
          secrets: [],
          computer: { copyEarlierFiles: () => undefined },
        } as unknown as RunContext;
        const call = {
          name,
          args:
            name === "read_history"
              ? { threadId: f.runs.M.threadId, messageId: message.id }
              : { scope: "my_chats", query: "private-lifetime-secret" },
          finish: async (value: unknown) => value,
        } as unknown as ToolCall;
        if (name === "search_history") {
          await expect(memoryTools[name]!(ctx, call)).rejects.toThrow(
            "my_chats is available only in direct human app runs",
          );
          return;
        }
        const value = await memoryTools[name]!(ctx, call);
        expect(JSON.stringify(value)).not.toContain("private-lifetime-secret");
        expect(value).toHaveProperty("messages", []);
      });
    },
    120_000,
  );
});
