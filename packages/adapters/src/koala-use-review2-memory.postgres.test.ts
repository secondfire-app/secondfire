import type { AdapterContext } from "@rakazo/adapter-kit";
import { answerRunInput, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApprovalAskBlock } from "./approvals/approval-ask.js";
import { koalaUsePreparePublication } from "./koala-use-publication.js";
import { loadAgentMemoryContext } from "./memory/memory-context.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala second review: denial preserves facts without blocking the answer", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  const worker = <T>(action: () => Promise<T>) => runAsSystem("review memory paths", action);
  const context = (person: keyof typeof f.runs): AdapterContext => ({
    ...f.runs[person],
    runId: f.runs[person].id,
    operationId: "review",
    traceId: "review",
    signal: new AbortController().signal,
  });
  const ctx = (person: keyof typeof f.runs) =>
    ({
      deps: { prisma: f.db, memory },
      context: context(person),
      run: f.runs[person],
      runId: f.runs[person].id,
      bot: { id: f.id("bot"), name: "Invented agent" },
      thread: { id: f.runs[person].threadId },
    }) as unknown as RunContext;
  beforeEach(async () => {
    f = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(f.db);
  }, 120_000);
  afterEach(async () => {
    await f?.cleanup();
  });
  async function prepare(name: string) {
    const proposed = {
      name,
      args: { path: "existing.md", content: "DENIED_NEW_PRIVATE_FACT", make_common: true },
    } as unknown as ToolRequest;
    await worker(() => koalaUsePreparePublication(ctx("M"), proposed));
    const effectId = f.id("deny-effect");
    const card = buildApprovalAskBlock(effectId, name, proposed.args, [], {
      summary: proposed.fleetSummary,
    });
    await worker(async () => {
      await f.db.externalEffect.create({
        data: {
          id: effectId,
          spaceId: f.id("space"),
          runId: f.runs.M.id,
          kind: name,
          idempotencyKey: effectId,
          status: "intended",
          request: proposed.args as never,
        },
      });
      await f.db.message.create({
        data: {
          id: f.id("deny-message"),
          threadId: f.id("private"),
          runId: f.runs.M.id,
          role: "bot",
          botId: f.id("bot"),
          seq: 2,
          blocks: [card] as never,
        },
      });
      await f.db.run.update({ where: { id: f.runs.M.id }, data: { status: "waiting_input" } });
    });
    return () =>
      worker(() =>
        answerRunInput(f.db, {
          spaceId: f.id("space"),
          threadId: f.id("private"),
          runId: f.runs.M.id,
          messageId: f.id("deny-message"),
          answeredByUserId: f.id("M"),
          answer: "deny",
        }),
      );
  }
  it.each(["remember", "save_shared_memory"])(
    "%s keeps a denied fact privately even when the common document exists",
    async (name) => {
      const scope = name === "remember" ? "bot" : "user";
      await worker(() =>
        memory.commit(
          {
            scope,
            ...(scope === "bot" ? { botId: f.id("bot") } : {}),
            path: name === "remember" ? "MEMORY.md" : "existing.md",
            content: "EXISTING_COMMON_FACT",
          },
          context("automatic"),
        ),
      );
      const deny = await prepare(name);
      expect(
        await worker(() => loadAgentMemoryContext(memory, f.id("bot"), context("M"))),
      ).not.toContain("DENIED_NEW_PRIVATE_FACT");
      expect(await deny()).not.toBeNull();
      expect(
        await worker(() => loadAgentMemoryContext(memory, f.id("bot"), context("M"))),
      ).toContain("DENIED_NEW_PRIVATE_FACT");
      expect(
        await worker(() => loadAgentMemoryContext(memory, f.id("bot"), context("N"))),
      ).not.toContain("DENIED_NEW_PRIVATE_FACT");
    },
    120_000,
  );
  it.each(["anchor removed", "reader removed"])(
    "commits denial after %s and skips the note conversion",
    async (change) => {
      const deny = await prepare("remember");
      if (change === "anchor removed")
        await f.owner.query('UPDATE runs SET "sourceMessageId"=NULL WHERE id=$1', [f.runs.M.id]);
      else
        await f.owner.query('DELETE FROM space_members WHERE "spaceId"=$1 AND "userId"=$2', [
          f.id("space"),
          f.id("M"),
        ]);
      expect(await deny()).not.toBeNull();
      expect(
        (
          await f.owner.query("SELECT status FROM external_effects WHERE id=$1", [
            f.id("deny-effect"),
          ])
        ).rows[0].status,
      ).toBe("denied");
      expect(
        (await f.owner.query(`SELECT path FROM memory_documents WHERE path LIKE '%/note-%'`)).rows,
      ).toEqual([]);
    },
    120_000,
  );
});
