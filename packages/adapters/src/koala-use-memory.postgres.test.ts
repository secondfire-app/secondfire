import type { AdapterContext } from "@rakazo/adapter-kit";
import { runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadRunMemoryContext } from "./memory/memory-context.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import { memoryTools } from "./runs/tools/run-tools-memory.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const PRIVATE = "M-only invented renewal code: eucalyptus-372.";
const COMMON = "Existing common invented memory: office opens at nine.";

suite("Koala memory origins with the restricted PostgreSQL role", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  type Run = Awaited<ReturnType<typeof createKoalaUseFixture>>["runs"]["M"];
  const context = (run: Run): AdapterContext => ({
    spaceId: run.spaceId,
    userId: run.userId,
    botId: run.botId,
    runId: run.id,
    operationId: run.id,
    traceId: run.id,
    signal: new AbortController().signal,
  });
  const prompt = (run: Run) =>
    runAsSystem("exercise the real worker memory loader", () =>
      loadRunMemoryContext(memory, run.botId, context(run)),
    );

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(fixture.db);
    expect(
      (
        await fixture.app.query(
          "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user",
        )
      ).rows[0],
    ).toEqual({ rolsuper: false, rolbypassrls: false });
    await runAsSystem("seed pre-installation memory without any origin row", () =>
      fixture.db.memoryDocument.create({
        data: {
          spaceId: fixture.id("space"),
          userId: fixture.id("T"),
          scope: "bot",
          botId: fixture.id("bot"),
          path: "legacy.md",
          content: COMMON,
        },
      }),
    );
    const run = fixture.runs.M;
    const ctx = {
      deps: { prisma: fixture.db, memory },
      runId: run.id,
      run,
      bot: { id: run.botId },
      thread: { id: run.threadId },
      context: context(run),
    } as unknown as RunContext;
    const call = {
      args: { content: PRIVATE },
      finish: async (value: unknown) => value,
    } as unknown as ToolCall;
    await runAsSystem("exercise remember from M's private chat", () =>
      memoryTools.remember!(ctx, call),
    );
  }, 120_000);

  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("keeps pre-installation memory common", async () => {
    expect(JSON.stringify(await prompt(fixture.runs.N))).toContain(COMMON);
  });

  it.each(["N", "T", "A", "automatic"] as const)(
    "does not place M's private memory in %s's prompt",
    async (person) => {
      expect(JSON.stringify(await prompt(fixture.runs[person]))).not.toContain(PRIVATE);
    },
  );

  it("allows M to use the source chat's memory from another own chat", async () => {
    expect(JSON.stringify(await prompt(fixture.runs.M2))).toContain(PRIVATE);
  });

  it("hides private documents from N's direct tenant read and search", async () => {
    const scope = { spaceId: fixture.id("space"), userId: fixture.id("N") };
    const documents = await runAsTenant(scope, () => fixture.db.memoryDocument.findMany());
    expect(JSON.stringify(documents)).not.toContain(PRIVATE);
    const result = await runAsSystem("exercise worker memory search", () =>
      memory.search(
        { scope: "all", botId: fixture.id("bot"), query: "eucalyptus-372" },
        context(fixture.runs.N),
      ),
    );
    expect(result).toEqual([]);
  });

  it("grants and revokes source memory on the next call of an existing run", async () => {
    await fixture.share("N");
    expect(JSON.stringify(await prompt(fixture.runs.N))).toContain(PRIVATE);
    await fixture.revoke("N");
    expect(JSON.stringify(await prompt(fixture.runs.N))).not.toContain(PRIVATE);
  });
});
