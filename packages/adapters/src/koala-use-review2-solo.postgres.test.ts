import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadAgentMemoryContext } from "./memory/memory-context.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala second review: original solo memory prompt", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  it("keeps original document paths and the exact prompt in a one-person company", async () => {
    await f.owner.query('DELETE FROM space_members WHERE "spaceId"=$1 AND "userId"<>$2', [
      f.id("space"),
      f.id("M"),
    ]);
    await runAsSystem("verify original solo memory", async () => {
      const context = {
        ...f.runs.M,
        runId: f.runs.M.id,
        operationId: "solo",
        traceId: "solo",
        signal: AbortSignal.timeout(30_000),
      };
      const memory = new MarkdownMemoryStore(f.db);
      await memory.commit(
        { scope: "bot", botId: f.id("bot"), path: "MEMORY.md", content: "SOLO_FACT" },
        context,
      );
      await memory.commit(
        { scope: "user", path: "shared.md", content: "SOLO_SHARED_FACT" },
        context,
      );
      const original = { ...context, runId: undefined };
      expect
        .soft(await loadAgentMemoryContext(memory, f.id("bot"), context))
        .toEqual(await loadAgentMemoryContext(memory, f.id("bot"), original));
      expect(
        (await memory.read({ scope: "bot", botId: f.id("bot") }, context)).documents[0]?.path,
      ).toBe("MEMORY.md");
    });
  });
});
