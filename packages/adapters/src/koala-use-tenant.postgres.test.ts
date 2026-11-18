import { createHash } from "node:crypto";
import type { AdapterContext, ComputerRef } from "@rakazo/adapter-kit";
import { koalaUseEditAudience, koalaUseMetadata, runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaUseReadFile, koalaUseWriteFile } from "./koala-use-files.js";
import { loadRunMemoryContext } from "./memory/memory-context.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";
import {
  addScratchpadItemFromTool,
  listScratchpadItemsFromTool,
} from "./tasks/scratchpad-tools.js";
import { createTicket, listBoardTickets } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala origins inside the actual background-job tenant context", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  let sandbox: FakeSandboxProvider;
  let computer: ComputerRef;
  const context = (person: keyof typeof f.runs): AdapterContext => ({
    ...f.runs[person],
    runId: f.runs[person].id,
    traceId: "test",
    operationId: "test",
    signal: new AbortController().signal,
  });
  const scope = (person: keyof typeof f.runs) => ({ ...f.runs[person], runId: f.runs[person].id });
  const work = <T>(person: keyof typeof f.runs, action: () => Promise<T>) =>
    runAsTenant(f.runs[person], action);
  const files = (person: keyof typeof f.runs) => ({
    prisma: f.db,
    botId: f.id("bot"),
    computerMode: "dedicated" as const,
    computer: async () => computer,
    context: context(person),
  });
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(f.db);
    sandbox = new FakeSandboxProvider();
    computer = await sandbox.provision({ botId: f.id("bot"), homePath: "test" }, context("M"));
  }, 120_000);
  afterAll(async () => {
    if (computer) await sandbox.destroy(computer, context("M"));
    await f?.cleanup();
  });
  it("restores the tenant connection after a metadata query inside a transaction", async () => {
    await work("N", () =>
      f.db.$transaction(async (tx) => {
        const [inside] = await koalaUseMetadata(
          tx,
          () => tx.$queryRaw<Array<{ enabled: boolean }>>`SELECT app_rls_bypass() AS enabled`,
        );
        expect(inside?.enabled).toBe(true);
        const [after] = await tx.$queryRaw<
          Array<{ enabled: boolean }>
        >`SELECT app_rls_bypass() AS enabled`;
        expect(after?.enabled).toBe(false);
        expect(await tx.run.findUnique({ where: { id: f.runs.M.id } })).toBeNull();
      }),
    );
  });
  it.each(["memory", "scratchpad", "ticket", "file"])(
    "saves a private %s under the run actor, without exposing it to N",
    async (kind) => {
      const text = `Private tenant ${kind} eucalyptus-892`;
      await work("M", async () => {
        if (kind === "memory")
          await memory.commit(
            { scope: "bot", botId: f.id("bot"), path: "tenant.md", content: text },
            context("M"),
          );
        if (kind === "scratchpad")
          expect(
            await addScratchpadItemFromTool({ prisma: f.db }, { ...scope("M"), title: text }),
          ).toHaveProperty("item");
        if (kind === "ticket")
          expect(
            await createTicket({ prisma: f.db }, { ...scope("M"), title: text }),
          ).toHaveProperty("ticket");
        if (kind === "file")
          await koalaUseWriteFile(sandbox, files("M"), "tenant.txt", Buffer.from(text));
      });
      await work("N", async () => {
        expect(
          JSON.stringify(await loadRunMemoryContext(memory, f.id("bot"), context("N"))),
        ).not.toContain(text);
        expect(
          JSON.stringify(await listScratchpadItemsFromTool({ prisma: f.db }, scope("N"))),
        ).not.toContain(text);
        expect(JSON.stringify(await listBoardTickets({ prisma: f.db }, scope("N")))).not.toContain(
          text,
        );
      });
      expect(
        (
          await f.owner.query(
            'SELECT count(*)::int AS count FROM koala_use_origins WHERE kind=$1 AND "sourceThreadId"=$2 AND "chatScoped"',
            [kind, f.id("private")],
          )
        ).rows[0].count,
      ).toBeGreaterThan(0);
    },
  );
  it("compares other full readers when asking for a cross-chat edit", async () => {
    const saved = await runAsSystem("seed a shared-source note", () =>
      addScratchpadItemFromTool({ prisma: f.db }, { ...scope("M"), title: "Shared source note" }),
    );
    if (!saved.item) throw new Error(JSON.stringify(saved));
    await f.share("N");
    try {
      const audience = await work("M2", () =>
        koalaUseEditAudience(f.db, context("M2"), {
          kind: "scratchpad",
          id: saved.item!.id,
          botIds: [f.id("bot")],
        }),
      );
      expect(audience.requiresConsent).toBe(true);
    } finally {
      await f.revoke("N");
    }
  });
  it("does not mistake another chat's hidden file origin for legacy common data", async () => {
    const stored = `.koala-use/chats/${Buffer.from(f.runs.N.threadId).toString("base64url")}/copied.txt`;
    const id = createHash("sha256")
      .update(JSON.stringify([f.id("bot"), stored]))
      .digest("hex");
    await sandbox.writeFile(
      computer,
      { path: stored, content: Buffer.from("Private copied attachment") },
      context("N"),
    );
    await f.owner.query(
      'INSERT INTO koala_use_origins(kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped","filePath","fileComputerId") VALUES (\'file\',$1,$2,$3,$4,$5,true,$6,$3)',
      [id, f.id("space"), f.id("bot"), f.id("private"), f.runs.M.id, stored],
    );
    await expect(
      work("N", () => koalaUseReadFile(sandbox, files("N"), "copied.txt")),
    ).rejects.toThrow("File not found");
  });
});
