import type { AdapterContext } from "@rakazo/adapter-kit";
import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApprovalAskBlock } from "./approvals/approval-ask.js";
import { koalaUsePreparePublication, koalaUsePublish } from "./koala-use-publication.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala common memory publication with restricted PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  let ctx: RunContext;
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise private publication", action);
  const context = (person: "M" | "N"): AdapterContext => {
    const run = fixture.runs[person];
    return {
      ...run,
      runId: run.id,
      operationId: run.id,
      traceId: run.id,
      signal: new AbortController().signal,
    };
  };
  const visible = (person: "M" | "N", query: string) =>
    worker(() => memory.search({ scope: "all", query }, context(person)));
  const request = (content: string, tool = "save_shared_memory") =>
    ({
      name: tool,
      args: { path: `shared-${content.slice(0, 12)}.md`, content, make_common: true },
    }) as unknown as ToolRequest;
  const call = (approved: boolean) =>
    ({
      bypassApproval: !approved,
      claimedEffect: approved,
      applied: { effect: { status: approved ? "approved" : "intended" } },
      finish: async (value: unknown) => value,
    }) as unknown as ToolCall;
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(fixture.db);
    ctx = {
      deps: { prisma: fixture.db, memory },
      context: context("M"),
      run: fixture.runs.M,
      runId: fixture.runs.M.id,
      bot: { id: fixture.id("bot"), name: "Invented agent" },
      thread: { id: fixture.id("private") },
    } as unknown as RunContext;
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("keeps the proposed shared memory private until a human approval", async () => {
    const content = "Private draft eucalyptus-491";
    const proposed = request(content);
    expect(await worker(() => koalaUsePreparePublication(ctx, proposed))).toBeUndefined();
    expect(proposed.koalaUseConsent).toBe("memory");
    expect(await visible("N", content)).toEqual([]);
    expect(await visible("M", content)).toHaveLength(1);
    expect(await worker(() => koalaUsePublish(ctx, proposed, call(false)))).toHaveProperty("error");
    expect(await visible("N", content)).toEqual([]);
    await worker(() => koalaUsePublish(ctx, proposed, call(true)));
    expect(await visible("N", content)).toHaveLength(1);
  });

  it("shows the whole memory and audience, without an Always allow choice", async () => {
    const content = `LONG-${"Invented ".repeat(450)}`.trim();
    const proposed = request(content, "remember");
    await worker(() => koalaUsePreparePublication(ctx, proposed));
    const card = buildApprovalAskBlock("effect", proposed.name, proposed.args, [], {
      summary: proposed.fleetSummary,
    });
    expect(card).toHaveProperty("detail", expect.stringContaining(content));
    expect(card).toHaveProperty(
      "detail",
      expect.stringContaining("Everyone who uses Invented agent will see it."),
    );
    expect(card).toHaveProperty("actions", [
      { id: "allow", label: "Allow once" },
      { id: "deny", label: "Deny" },
    ]);
    expect(await visible("N", content)).toEqual([]);
  });

  it("rejects approval when the common document changed after the preview", async () => {
    const content = "Concurrent draft eucalyptus-492";
    const proposed = request(content);
    await worker(() => koalaUsePreparePublication(ctx, proposed));
    await worker(() =>
      memory.commit(
        { scope: "user", path: String(proposed.args.path), content: "Newer common content" },
        { ...context("M"), runId: undefined },
      ),
    );
    await expect(worker(() => koalaUsePublish(ctx, proposed, call(true)))).rejects.toThrow();
    expect(await visible("N", content)).toEqual([]);
    expect(await visible("M", content)).toHaveLength(1);
  });
});
