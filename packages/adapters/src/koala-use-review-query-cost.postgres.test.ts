import type { AdapterContext } from "@rakazo/adapter-kit";
import {
  koalaUseEditAudience,
  koalaUseOperation,
  koalaUseVisibleIds,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listScratchpadItemsFromTool } from "./tasks/scratchpad-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala read predicates stay bounded as hidden deposits grow", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const queries: Array<{ model?: string; operation: string; args: string }> = [];
  const worker = <T>(fn: () => Promise<T>) => runAsSystem("review bounded query costs", fn);
  const context = (person: keyof typeof f.runs): AdapterContext & { botId: string } => ({
    ...f.runs[person],
    runId: f.runs[person].id,
    operationId: "cost",
    traceId: "cost",
    signal: new AbortController().signal,
  });
  let db: typeof f.db;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    db = f.db.$extends({
      query: {
        async $allOperations({ model, operation, args, query }) {
          queries.push({ model, operation, args: JSON.stringify(args) });
          return query(args);
        },
      },
    }) as typeof f.db;
    await f.owner.query(
      `INSERT INTO scratchpad_items (id,"spaceId","botId","userId",title,notes,"updatedAt") SELECT $1||'-note-'||n,$2,$3,$4,'Private note','Invented',now() FROM generate_series(1,300) n`,
      [f.id("cost"), f.id("space"), f.id("bot"), f.id("M")],
    );
    await f.owner.query(
      `INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped") SELECT 'scratchpad',id,"spaceId","botId",$1,$2,true FROM scratchpad_items WHERE "spaceId"=$3`,
      [f.id("private"), f.runs.M.id, f.id("space")],
    );
    await worker(() =>
      new MarkdownMemoryStore(db).commit(
        { scope: "bot", botId: f.id("bot"), path: "cost.md", content: "PRIVATE_COST" },
        context("M"),
      ),
    );
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  it("filters in SQL without shipping hundreds of hidden item IDs into Prisma", async () => {
    queries.length = 0;
    expect(
      await worker(() => listScratchpadItemsFromTool({ prisma: db }, context("N"))),
    ).toMatchObject({ items: [] });
    const read = queries.find((q) => q.model === "ScratchpadItem" && q.operation === "findMany")!;
    expect(read.args.length).toBeLessThan(1_500);
    expect(read.args).not.toContain('"notIn"');
    expect(queries.some((q) => q.args.includes("koala_use_hidden_items"))).toBe(false);
  });
  it("resolves the run origin once for a complete memory read including labels", async () => {
    queries.length = 0;
    await worker(() =>
      new MarkdownMemoryStore(db).read(
        { scope: "bot", botId: f.id("bot"), path: "cost.md" },
        context("M"),
      ),
    );
    const origins = queries.filter(
      (q) => q.operation === "$queryRaw" && q.args.includes('AS \\"sourceRunId\\"'),
    );
    // Inspect the SQL itself, not the number of returned documents.
    expect(origins.length).toBeLessThanOrEqual(1);
    expect(queries.some((q) => q.args.includes("koala_use_hidden_items"))).toBe(false);
  });
  it("shares origin work inside one assembly and refreshes readers on the next call", async () => {
    await f.share("N");
    queries.length = 0;
    const memory = new MarkdownMemoryStore(db);
    await worker(() =>
      koalaUseOperation(async () => {
        expect(
          (await memory.read({ scope: "bot", botId: f.id("bot") }, context("N"))).documents,
        ).toHaveLength(1);
        expect(
          (await memory.read({ scope: "bot", botId: f.id("bot") }, context("N"))).documents,
        ).toHaveLength(1);
      }),
    );
    expect(
      queries.filter((q) => q.operation === "$queryRaw" && q.args.includes('AS \\"sourceRunId\\"')),
    ).toHaveLength(1);
    await f.revoke("N");
    expect(
      (await worker(() => memory.read({ scope: "bot", botId: f.id("bot") }, context("N"))))
        .documents,
    ).toEqual([]);
  });
  it("does not reveal another chat's readers through the internal SQL helper", async () => {
    await expect(
      runAsTenant(
        { spaceId: f.id("space"), userId: f.id("N") },
        () => db.$queryRaw`SELECT * FROM koala_use_chat_readers(ARRAY[${f.id("private")}]::text[])`,
      ),
    ).rejects.toThrow("Signed system context required");
    const rows = await worker(
      () => db.$queryRaw`SELECT * FROM koala_use_chat_readers(ARRAY[${f.id("private")}]::text[])`,
    );
    expect(rows).toEqual([{ thread_id: f.id("private"), user_id: f.id("M") }]);
  });
  it("filters requested private IDs even when the tenant cannot see their origin rows", async () => {
    const ids = await runAsTenant({ spaceId: f.id("space"), userId: f.id("N") }, () =>
      koalaUseVisibleIds(db, "scratchpad", context("N"), [`${f.id("cost")}-note-1`]),
    );
    expect(ids).toEqual([]);
  });
  it("compares chat audiences in one set query and rechecks changed sharing", async () => {
    await f.share("N");
    queries.length = 0;
    expect(
      await worker(() =>
        koalaUseEditAudience(db, context("M2"), {
          kind: "scratchpad",
          id: `${f.id("cost")}-note-1`,
          botIds: [f.id("bot")],
        }),
      ),
    ).toMatchObject({ requiresConsent: true });
    expect(queries.some((q) => /koala_use_full_threads\(m\./.test(q.args))).toBe(false);
    await f.revoke("N");
    expect(
      await worker(() =>
        koalaUseEditAudience(db, context("M2"), {
          kind: "scratchpad",
          id: `${f.id("cost")}-note-1`,
          botIds: [f.id("bot")],
        }),
      ),
    ).toMatchObject({ requiresConsent: false });
  });
});
