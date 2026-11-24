import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { AdapterContext } from "@rakazo/adapter-kit";
import { koalaWriterChat, runAsSystem, runAsTenant } from "@rakazo/db";
import { seedKoalaCompanyMember } from "@rakazo/db/koala-access-fixtures-test-support";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadRunMemoryContext } from "../../../packages/adapters/src/memory/memory-context.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

/**
 * Koala fork, scrittore unico, fase 1 (24/11/2026): what a guest of a space reads of its memory
 * today. It fixes a fact, not a wish: a guest who is a member of the space receives the common
 * memory in the text of the agent it uses, and does not read the sheets. The writer of the memory
 * therefore counts a guest among «everyone»: whether a guest should read the company's memory at
 * all is a question for the owner, and this test is where a change of the rule would show.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const COMMON = "Invented company memory: the warehouse closes at juniper-618.";

suite("Koala memory and a guest of the space", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  let root: string;
  const id = (key: string) => fixture.id(key);
  const context = (userId: string, runId: string): AdapterContext => ({
    spaceId: id("space"),
    userId,
    botId: id("bot"),
    runId,
    operationId: runId,
    traceId: runId,
    signal: new AbortController().signal,
  });
  const api = (userId: string) =>
    createRouterClient(
      createRouter({
        prisma: fixture.db,
        env: { memorySheets: { directory: root, spaceId: id("space") } },
      } as unknown as RouterDeps),
      {
        context: {
          actor: {
            spaceId: id("space"),
            userId,
            email: `${userId}@example.test`,
            isDeploymentOwner: false,
          },
          sessionId: `${userId}-session`,
        },
      },
    );

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(fixture.db);
    root = await mkdtemp(join(tmpdir(), "koala-memory-guest-"));
    await mkdir(join(root, "Company"));
    await writeFile(join(root, "Company", "index.md"), "# Invented company sheet");
    const { owner } = fixture;
    // G is a guest of the space, with the agent in full and a chat of its own.
    await owner.query('INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,\'G\',$2,now())', [
      id("G"),
      `${id("G")}@example.test`,
    ]);
    await seedKoalaCompanyMember(fixture.db, {
      spaceId: id("space"),
      userId: id("G"),
      role: "guest",
    });
    await owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES ($1,$2,$3,\'user\',$4,\'full\',NULL)',
      [id("grant-G"), id("space"), id("bot"), id("G")],
    );
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)',
      [id("chat-g"), id("space"), id("bot"), id("G")],
    );
    await owner.query(
      'INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,title) VALUES ($1,$2,$3,$4,\'G\',\'personal\',\'Chat of G\')',
      [id("chat-g"), id("space"), id("bot"), id("G")],
    );
    await owner.query(
      'INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId","botId") VALUES ($1,$2,1,\'user\',\'[{"kind":"text","text":"Invented request"}]\',$3,$4)',
      [id("message-g"), id("chat-g"), id("G"), id("bot")],
    );
    await owner.query(
      'INSERT INTO tasks (id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt") VALUES ($1,$2,$3,$4,$5,\'Invented request\',\'completed\',now())',
      [id("task-g"), id("space"), id("bot"), id("chat-g"), id("G")],
    );
    await owner.query(
      'INSERT INTO runs (id,"spaceId","botId","threadId","userId","taskId","sourceMessageId",status,trigger,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,\'completed\',\'user\',now())',
      [id("run-g"), id("space"), id("bot"), id("chat-g"), id("G"), id("task-g"), id("message-g")],
    );
    await runAsSystem("seed the company's common memory", () =>
      memory.commit(
        { scope: "user", path: "MEMORY.md", content: `- 2026-11-24: ${COMMON}\n` },
        { ...context(id("T"), "seed"), runId: undefined, botId: undefined },
      ),
    );
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("is a member of the space with the guest's role", async () => {
    const rows = await fixture.owner.query(
      'SELECT role FROM space_members WHERE "spaceId"=$1 AND "userId"=$2',
      [id("space"), id("G")],
    );
    expect(rows.rows).toEqual([{ role: "guest" }]);
  });

  it("receives the company's common memory in the text of the agent it uses", async () => {
    const prompt = await runAsSystem("exercise the real worker memory loader", async () =>
      JSON.stringify(await loadRunMemoryContext(memory, id("bot"), context(id("G"), id("run-g")))),
    );
    expect(prompt).toContain(COMMON);
  });

  it("reads the common memory document with its own permissions too", async () => {
    const documents = await runAsTenant({ spaceId: id("space"), userId: id("G") }, () =>
      fixture.db.memoryDocument.findMany({ where: { scope: "user" }, select: { content: true } }),
    );
    expect(JSON.stringify(documents)).toContain(COMMON);
  });

  it("does not read the sheets of the memory, which a member reads", async () => {
    await expect(api(id("G")).memorySheets.list({})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api(id("G")).memorySheets.read({ path: "Company/index.md" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const seen = await api(id("M")).memorySheets.list({});
    expect(seen.sheets.map((sheet) => sheet.path)).toContain("Company/index.md");
  });

  it("is counted by the writer among the people who read the company's memory", async () => {
    const chat = await runAsSystem("read who reads a chat for the memory writer", () =>
      koalaWriterChat(fixture.db, { spaceId: id("space"), threadId: id("chat-g") }),
    );
    expect(chat?.readers).toEqual([id("G")]);
    expect(chat?.members).toContain(id("G"));
    // A private chat of the guest stays the guest's: fewer readers than members.
    expect(chat!.readers.length).toBeLessThan(chat!.members.length);
  });
});
