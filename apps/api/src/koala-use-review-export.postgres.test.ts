import { mkdtemp, rm } from "node:fs/promises";
import { createRouterClient } from "@orpc/server";
import type { ArtifactStore, JobPublisher, SandboxProvider } from "@rakazo/adapter-kit";
import { LocalAgentHomeStore } from "@rakazo/adapters";
import type { AccountExportRecord } from "@rakazo/contracts";
import {
  createKoalaChatsService,
  createThreadEvents,
  readAccountExport,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadAgentMemoryContext } from "../../../packages/adapters/src/memory/memory-context.js";
import { addScratchpadItemFromTool } from "../../../packages/adapters/src/tasks/scratchpad-tools.js";
import { commentTicket, createTicket } from "../../../packages/adapters/src/tasks/ticket-tools.js";
import { importAccount } from "./account/account-import.js";
import {
  buildArchive,
  chunked,
  exportFiles,
  manifestFor,
} from "./account/account-import.test-support.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: archive privacy provenance", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let records: Array<{ type: string; [key: string]: unknown }>;
  let directory: string;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    directory = await mkdtemp(
      "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa3-20261117/revisione/archive-",
    );
    await runAsSystem("invented private archive records", async () => {
      const scope = { ...f.runs.T, runId: f.runs.T.id };
      const context = {
        ...scope,
        operationId: "review",
        traceId: "review",
        signal: AbortSignal.timeout(30_000),
      };
      await new MarkdownMemoryStore(f.db).commit(
        { scope: "bot", botId: scope.botId, path: "MEMORY.md", content: "Private exported memory" },
        context,
      );
      await addScratchpadItemFromTool(
        { prisma: f.db },
        { ...scope, title: "Private exported note" },
      );
      const ticket = (
        await createTicket({ prisma: f.db }, { ...scope, title: "Private exported ticket" })
      ).ticket!;
      await commentTicket(
        { prisma: f.db },
        { ...scope, id: ticket.id, body: "Private exported comment" },
      );
      await f.share("T");
      const message = await f.db.message.create({
        data: {
          threadId: f.runs.M.threadId,
          seq: 77,
          role: "user",
          authorUserId: f.id("T"),
          blocks: [{ kind: "text", text: "Invented shared request" }],
        },
      });
      const task = await f.db.task.create({
        data: {
          spaceId: scope.spaceId,
          userId: scope.userId,
          botId: scope.botId,
          threadId: f.runs.M.threadId,
          prompt: "Invented shared request",
          status: "completed",
        },
      });
      const run = await f.db.run.create({
        data: {
          spaceId: scope.spaceId,
          userId: scope.userId,
          botId: scope.botId,
          threadId: f.runs.M.threadId,
          taskId: task.id,
          trigger: "user",
          status: "completed",
          sourceMessageId: message.id,
        },
      });
      await new MarkdownMemoryStore(f.db).commit(
        {
          scope: "bot",
          botId: scope.botId,
          path: "shared-reader.md",
          content: "Private fact from another person's chat",
        },
        { ...context, runId: run.id },
      );
      await f.db.artifact.create({
        data: {
          spaceId: scope.spaceId,
          userId: scope.userId,
          botId: scope.botId,
          runId: run.id,
          name: "Private archived attachment.txt",
          mimeType: "text/plain",
          size: 20,
          hash: "invented-private-archive",
          storageKey: "invented-private-archive",
        },
      });
      const source = await readAccountExport(f.db, f.id("T"));
      records = [];
      for await (const record of source.spaces
        .find((space) => space.id === f.id("space"))!
        .records())
        records.push(record);
    });
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  const importRecords = (rows: typeof records, solo = false) => {
    const noop = new Proxy({}, { get: () => async () => undefined });
    return importAccount(
      {
        prisma: f.db,
        artifacts: {
          put: async () => ({ id: "invented-imported-attachment", hash: "invented" }),
          remove: async () => undefined,
        } as unknown as ArtifactStore,
        home: new LocalAgentHomeStore(directory),
        sandbox: noop as SandboxProvider,
        jobs: noop as JobPublisher,
        memoryProviders: { resolve: async () => null },
        dataDir: directory,
        maxArtifactBytes: 1024 * 1024,
      },
      {
        spaceId: f.id(solo ? "other" : "space"),
        userId: f.id(solo ? "X" : "T"),
        email: "invented-t@example.test",
        isDeploymentOwner: false,
      },
      chunked(
        buildArchive(
          exportFiles(manifestFor([{ id: f.id("space"), name: "Invented imported archive" }]), [
            {
              id: f.id("space"),
              records: rows as AccountExportRecord[],
              artifacts: rows
                .filter((row) => row.type === "artifact")
                .map((row) => [String(row.id), "Invented private attachment"]),
            },
          ]),
        ),
      ),
    );
  };
  it("imports an orphan private memory into the importer's archive chat and hides it from N", async () => {
    const result = await importRecords(records);
    const spaceId = result.spaces[0]!.id;
    await runAsSystem("inspect imported privacy", async () => {
      // Content is encrypted at rest; compare the decrypted result, never SQL ciphertext.
      const doc = (await f.db.memoryDocument.findMany({ where: { spaceId } })).find(
        (row) => row.content === "Private fact from another person's chat",
      )!;
      expect(doc).toBeDefined();
      const origin = await f.owner.query(
        'SELECT o."chatScoped",o."sourceThreadId",c."ownerUserId" FROM koala_use_origins o JOIN koala_chats c ON c."threadId"=o."sourceThreadId" WHERE o.kind=\'memory\' AND o."itemId"=$1',
        [doc.id],
      );
      expect(origin.rows[0]).toMatchObject({
        chatScoped: true,
        ownerUserId: f.id("T"),
      });
      const { chats } = await createKoalaChatsService(f.db).list({ spaceId, userId: f.id("T") });
      expect(chats.find((chat) => chat.threadId === origin.rows[0].sourceThreadId)?.title).toBe(
        "Imported private archive",
      );
      await f.db.spaceMember.create({
        data: {
          id: f.id("import-member-N"),
          createdAt: new Date(),
          spaceId,
          organizationId: f.id("space"),
          userId: f.id("N"),
          role: "member",
        },
      });
      await f.owner.query(
        'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level) VALUES ($1,$2,$3,\'user\',$4,\'full\')',
        [f.id("import-grant-n"), spaceId, doc.botId, f.id("N")],
      );
      expect(
        await runAsTenant({ spaceId, userId: f.id("N") }, () =>
          f.db.memoryDocument.findUnique({ where: { id: doc.id } }),
        ),
      ).toBeNull();
      const attachment = await f.db.artifact.findFirstOrThrow({
        where: { spaceId, name: "Private archived attachment.txt" },
      });
      expect(
        await runAsTenant({ spaceId, userId: f.id("N") }, () =>
          f.db.artifact.findUnique({ where: { id: attachment.id } }),
        ),
      ).toBeNull();
      const nChat = await createKoalaChatsService(f.db).create(
        { spaceId, userId: f.id("N") },
        { botId: doc.botId!, clientNonce: "invented-import-reader" },
      );
      for (const person of ["T", "N"] as const) {
        const threadId = person === "T" ? origin.rows[0].sourceThreadId : nChat.threadId;
        const userId = f.id(person);
        const message = await f.db.message.create({
          data: {
            threadId,
            seq: 1,
            role: "user",
            authorUserId: userId,
            blocks: [{ kind: "text", text: "Invented imported read" }],
          },
        });
        const task = await f.db.task.create({
          data: {
            spaceId,
            userId,
            botId: doc.botId!,
            threadId,
            prompt: "Invented imported read",
            status: "completed",
          },
        });
        const run = await f.db.run.create({
          data: {
            spaceId,
            userId,
            botId: doc.botId!,
            threadId,
            taskId: task.id,
            sourceMessageId: message.id,
            trigger: "user",
            status: "completed",
          },
        });
        const context = {
          spaceId,
          userId,
          botId: doc.botId!,
          runId: run.id,
          operationId: "review",
          traceId: "review",
          signal: AbortSignal.timeout(30_000),
        };
        const prompt = await loadAgentMemoryContext(
          new MarkdownMemoryStore(f.db),
          doc.botId!,
          context,
        );
        if (person === "T") expect(prompt).toContain("Private fact from another person's chat");
        else expect(prompt ?? "").not.toContain("Private fact from another person's chat");
      }
      const rows = await runAsTenant({ spaceId, userId: f.id("N") }, async () => ({
        notes: await f.db.scratchpadItem.findMany({ where: { spaceId } }),
        tickets: await f.db.ticket.findMany({ where: { spaceId } }),
        comments: await f.db.ticketComment.findMany({ where: { spaceId } }),
      }));
      expect(rows).toEqual({ notes: [], tickets: [], comments: [] });
    });
  });
  it("skips a private item without its agent and reports its type, count and reason", async () => {
    const rows = records.map((row) =>
      row.type === "memory_document" && row.content === "Private fact from another person's chat"
        ? {
            ...row,
            botId: "agent-not-in-archive",
            koalaUseOrigin: {
              chatScoped: true,
              botId: "agent-not-in-archive",
              threadId: "chat-not-in-archive",
            },
          }
        : row,
    );
    const result = await importRecords(rows);
    expect(result).toHaveProperty("koalaUseSkipped", [
      { kind: "memory", count: 1, reason: "agent_missing" },
    ]);
    await runAsSystem("inspect skipped private item", async () => {
      const documents = await f.db.memoryDocument.findMany({
        where: { spaceId: result.spaces[0]!.id },
      });
      expect(
        documents.some((row) => row.content === "Private fact from another person's chat"),
      ).toBe(false);
    });
  });
  it("can export a private record whose source chat is not in the archive", () => {
    expect(
      records.some(
        (row) =>
          row.type === "memory_document" &&
          row.content === "Private fact from another person's chat",
      ),
    ).toBe(true);
    expect(records.some((row) => row.type === "thread" && row.id === f.runs.M.threadId)).toBe(
      false,
    );
  });
  it.each(["memory_document", "scratchpad_item", "ticket", "ticket_comment"])(
    "exports the private %s with its source chat",
    (type) => {
      const record = records.find(
        (row) =>
          row.type === type &&
          (type !== "memory_document" || row.content === "Private exported memory"),
      )!;
      expect(record).toBeDefined();
      expect(record).toHaveProperty("koalaUseOrigin.threadId", f.runs.T.threadId);
      expect(record).toHaveProperty("koalaUseOrigin.chatScoped", true);
    },
  );
  it("keeps the original common import for a solo receiving company", async () => {
    await f.owner.query("UPDATE member SET role='owner' WHERE \"userId\"=$1", [f.id("X")]);
    await f.owner.query("UPDATE space_members SET role='owner' WHERE \"userId\"=$1", [f.id("X")]);
    const result = await importRecords(records, true);
    const spaceId = result.spaces[0]!.id;
    const origins = await f.owner.query(
      'SELECT * FROM koala_use_origins WHERE "spaceId"=$1 AND "chatScoped"',
      [spaceId],
    );
    expect(origins.rows).toEqual([]);
    const chats = await f.owner.query(
      "SELECT * FROM koala_chats WHERE \"spaceId\"=$1 AND title='Imported private archive'",
      [spaceId],
    );
    expect(chats.rows).toEqual([]);
  });
  it("duplicates agent configuration without copying private memories, notes or tickets", async () => {
    const client = createRouterClient(
      createRouter({
        prisma: f.db,
        events: createThreadEvents(f.db),
        env: {},
      } as unknown as RouterDeps),
      {
        context: {
          actor: {
            spaceId: f.id("space"),
            userId: f.id("T"),
            email: "invented-t@example.test",
            isDeploymentOwner: false,
          },
          sessionId: "invented",
        },
      },
    );
    const duplicate = await client.bots.duplicate({ botId: f.id("bot") });
    await runAsSystem("inspect duplicated agent deposits", async () => {
      const data = await Promise.all([
        f.db.memoryDocument.findMany({ where: { botId: duplicate.id } }),
        f.db.scratchpadItem.findMany({ where: { botId: duplicate.id } }),
        f.db.ticket.findMany({
          where: { OR: [{ assigneeBotId: duplicate.id }, { createdByBotId: duplicate.id }] },
        }),
      ]);
      expect(JSON.stringify(data)).not.toContain("Private exported");
      expect(data[1]).toEqual([]);
      expect(data[2]).toEqual([]);
    });
  });
});
