import type { AdapterContext } from "@rakazo/adapter-kit";
import { answerRunInput, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApprovalAskBlock } from "./approvals/approval-ask.js";
import { koalaUsePrepareConsent } from "./koala-use-consent.js";
import { koalaUseApplyEdit } from "./koala-use-edits.js";
import { koalaUsePreparePublication, koalaUsePublish } from "./koala-use-publication.js";
import { loadAgentMemoryContext } from "./memory/memory-context.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { memoryTools } from "./runs/tools/run-tools-memory.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala memory priority, usable paths and resolved drafts", () => {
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
  const call = (args: Record<string, unknown>, approved = false) =>
    ({
      args,
      bypassApproval: !approved,
      claimedEffect: approved,
      applied: { effect: { status: approved ? "approved" : "intended" } },
      finish: async (value: unknown) => value,
    }) as unknown as ToolCall;
  const save = (person: keyof typeof f.runs, path: string, content: string) =>
    worker(() =>
      memory.commit({ scope: "bot", botId: f.id("bot"), path, content }, context(person)),
    );
  const read = (person: keyof typeof f.runs, path?: string) =>
    worker(() => memory.read({ scope: "bot", botId: f.id("bot"), path }, context(person)));
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(f.db);
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });

  it("reserves the prompt first for common MEMORY.md, then current chat, then other chats", async () => {
    await save("automatic", "MEMORY.md", "COMMON_FIRST");
    await save("M", "MEMORY.md", `CURRENT_SECOND ${"c".repeat(1_500)}`);
    await save("M2", "MEMORY.md", `OTHER_LAST ${"o".repeat(1_500)}`);
    const prompt = await worker(() =>
      loadAgentMemoryContext(memory, f.id("bot"), context("M"), 1_024),
    );
    expect(prompt).toContain("COMMON_FIRST");
    expect(prompt).toContain("CURRENT_SECOND");
    expect(prompt).not.toContain("OTHER_LAST");
    expect(prompt).toContain("Chat: Chat private");
    expect(prompt).not.toContain("koala-use/");
  });
  it("opens and edits a displayed path from another readable chat without adding a prefix", async () => {
    await save("M", "editable.md", "BEFORE_PATH_EDIT");
    const doc = (await read("M2")).documents.find((d) => d.content === "BEFORE_PATH_EDIT")!;
    expect(doc.path).toBe(`@chats/${f.id("private")}/editable.md`);
    expect((await read("M2", doc.path)).documents).toHaveLength(1);
    expect(
      await worker(() =>
        memoryTools.remember!(ctx("M2"), call({ path: doc.path, read_only: true, content: "" })),
      ),
    ).toMatchObject({ content: "BEFORE_PATH_EDIT" });
    await worker(() =>
      memoryTools.remember!(
        ctx("M2"),
        call({ path: doc.path, old_text: "BEFORE_PATH_EDIT", content: "AFTER_PATH_EDIT" }),
      ),
    );
    expect((await read("M", "editable.md")).documents[0]?.content).toBe("AFTER_PATH_EDIT");
    for (const person of ["N", "T", "A", "automatic"] as const) {
      expect((await read(person, doc.path)).documents).toEqual([]);
      await expect(save(person, doc.path, "FORBIDDEN")).rejects.toThrow("Resource not found");
    }
  });
  it("opens and edits a displayed common handle without changing legacy bare-path behavior", async () => {
    await save("automatic", "common-other.md", "COMMON_OTHER");
    const doc = (await read("automatic")).documents.find((d) => d.content === "COMMON_OTHER")!;
    expect(doc.path).toBe("@common/common-other.md");
    expect(
      await worker(() =>
        memoryTools.remember!(
          ctx("automatic"),
          call({ path: doc.path, read_only: true, content: "" }),
        ),
      ),
    ).toMatchObject({ content: "COMMON_OTHER" });
    await worker(() =>
      memoryTools.remember!(
        ctx("automatic"),
        call({ path: doc.path, old_text: "COMMON_OTHER", content: "COMMON_OTHER_EDITED" }),
      ),
    );
    expect((await read("automatic", "common-other.md")).documents[0]?.content).toBe(
      "COMMON_OTHER_EDITED",
    );
  });
  it("requires the existing approval before editing a displayed path with wider readers", async () => {
    await save("M", "wider.md", "ORIGINAL_WIDER");
    await f.share("N");
    const path = `@chats/${f.id("private")}/wider.md`;
    const proposed = {
      name: "remember",
      args: { path, old_text: "ORIGINAL_WIDER", content: "APPROVED_WIDER" },
    } as unknown as ToolRequest;
    await worker(() => koalaUsePrepareConsent(ctx("M2"), proposed));
    expect(proposed.koalaUseConsent).toBe("edit");
    await expect(save("M2", path, "UNAPPROVED_WIDER")).rejects.toThrow("approval");
    await worker(() =>
      koalaUseApplyEdit(ctx("M2"), proposed, call(proposed.args, true), () =>
        memoryTools.remember!(ctx("M2"), call(proposed.args, true)),
      ),
    );
    expect((await read("N", path)).documents[0]?.content).toBe("APPROVED_WIDER");
    await f.revoke("N");
    expect((await read("N", path)).documents).toEqual([]);
  });
  it("opens common handles, asks before changing them, and preserves separate space rules", async () => {
    await worker(() =>
      memory.commit(
        { scope: "user", path: "RULES.md", content: "RULES_SEPARATE" },
        { ...context("M"), botId: undefined, runId: undefined },
      ),
    );
    const rules = await worker(() =>
      memory.read({ scope: "user", path: "RULES.md" }, context("M")),
    );
    expect(rules.documents[0]?.path).toBe("RULES.md");
    const proposed = {
      name: "remember",
      args: { path: "@common/MEMORY.md", content: "COMMON_EDIT", old_text: "COMMON_FIRST" },
    } as unknown as ToolRequest;
    await worker(() => koalaUsePrepareConsent(ctx("M"), proposed));
    expect(proposed.koalaUseConsent).toBe("edit");
    await expect(save("M", "@common/MEMORY.md", "UNAPPROVED_COMMON")).rejects.toThrow("approval");
    await worker(() =>
      koalaUseApplyEdit(ctx("M"), proposed, call(proposed.args, true), () =>
        memoryTools.remember!(ctx("M"), call(proposed.args, true)),
      ),
    );
    expect((await read("N", "@common/MEMORY.md")).documents[0]?.content).toBe("COMMON_EDIT");
  });
  it("removes a publication draft after successful approval", async () => {
    const proposed = {
      name: "save_shared_memory",
      args: { path: "draft-yes.md", content: "YES_DRAFT" },
    } as unknown as ToolRequest;
    await worker(() => koalaUsePreparePublication(ctx("M"), proposed));
    await worker(() => koalaUsePublish(ctx("M"), proposed, call(proposed.args, true)));
    const docs = (await read("M")).documents.filter((d) => d.content === "YES_DRAFT");
    expect(docs).toEqual([]);
  });
  it("excludes a pending draft from the prompt, then keeps the fact privately after actual denial", async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const proposed = {
        name: "save_shared_memory",
        args: { path: "draft-no.md", content: "NO_DRAFT_PRIVATE" },
      } as unknown as ToolRequest;
      await worker(() => koalaUsePreparePublication(ctx("M"), proposed));
      if (attempt === 0)
        expect(
          await worker(() => loadAgentMemoryContext(memory, f.id("bot"), context("M"))),
        ).not.toContain("NO_DRAFT_PRIVATE");
      const effectId = f.id(`deny-effect-${attempt}`);
      const card = buildApprovalAskBlock(effectId, proposed.name, proposed.args, [], {
        summary: proposed.fleetSummary,
      });
      await worker(async () => {
        await f.db.externalEffect.create({
          data: {
            id: effectId,
            spaceId: f.id("space"),
            runId: f.runs.M.id,
            kind: proposed.name,
            idempotencyKey: effectId,
            status: "intended",
            request: proposed.args as never,
          },
        });
        await f.db.message.create({
          data: {
            id: f.id(`deny-message-${attempt}`),
            threadId: f.id("private"),
            runId: f.runs.M.id,
            role: "bot",
            botId: f.id("bot"),
            seq: 2 + attempt,
            blocks: [card] as never,
          },
        });
        await f.db.run.update({ where: { id: f.runs.M.id }, data: { status: "waiting_input" } });
        const answer = await answerRunInput(f.db, {
          spaceId: f.id("space"),
          threadId: f.id("private"),
          runId: f.runs.M.id,
          messageId: f.id(`deny-message-${attempt}`),
          answeredByUserId: f.id("M"),
          answer: "deny",
        });
        expect(answer).not.toBeNull();
      });
    }
    const docs = (await read("M")).documents.filter((d) => d.content === "NO_DRAFT_PRIVATE");
    expect(docs).toHaveLength(1);
    expect(docs[0]?.path).not.toContain("publication-");
    expect(
      await worker(() => memory.search({ scope: "all", query: "NO_DRAFT_PRIVATE" }, context("N"))),
    ).toEqual([]);
  });
});
