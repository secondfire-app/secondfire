import type { AdapterContext } from "@rakazo/adapter-kit";
import { runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaUsePreparePublication } from "./koala-use-publication.js";
import { loadRunMemoryContext } from "./memory/memory-context.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { memoryTools } from "./runs/tools/run-tools-memory.js";

/**
 * Koala fork, scrittore unico, fase 1 (24/11/2026): what today's product does with a fact written
 * from the «Attività dell'agente» chat (the agent's primary thread) of an agent few people see.
 *
 * In the fixture M and N see the agent in full, H has it hidden. H works with an agent of its own.
 * The question: does H receive what the first agent writes from its activity chat?
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const NOTE = "Invented activity note: supplier code larch-518.";
const SHARED = "Invented activity fact: credit line raised to walnut-733.";

suite("Koala memory written from the activity chat of an agent few people see", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  type Run = Awaited<ReturnType<typeof createKoalaUseFixture>>["runs"]["M"];
  let activity: Run;
  let hidden: Run;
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
    runAsSystem("exercise the real worker memory loader", async () =>
      JSON.stringify(await loadRunMemoryContext(memory, run.botId, context(run))),
    );
  const toolContext = (run: Run) =>
    ({
      deps: { prisma: fixture.db, memory },
      runId: run.id,
      run,
      bot: { id: run.botId, name: "Koala test agent" },
      thread: { id: run.threadId },
      context: context(run),
    }) as unknown as RunContext;
  const call = (args: Record<string, unknown>) =>
    ({ args, finish: async (value: unknown) => value }) as unknown as ToolCall;

  /** A turn a person started: its message, its task and its run, like the fixture's own. */
  async function personRun(key: string, person: string, thread: string, botId: string) {
    const { id, owner } = fixture;
    await owner.query(
      'INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId","botId") VALUES ($1,$2,(SELECT COALESCE(max(seq),0)+1 FROM messages WHERE "threadId"=$2),\'user\',\'[{"kind":"text","text":"Invented request"}]\',$3,$4)',
      [id(`message-${key}`), thread, id(person), botId],
    );
    await owner.query(
      'INSERT INTO tasks (id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt") VALUES ($1,$2,$3,$4,$5,\'Invented request\',\'completed\',now())',
      [id(`task-${key}`), id("space"), botId, thread, id(person)],
    );
    await owner.query(
      'INSERT INTO runs (id,"spaceId","botId","threadId","userId","taskId","sourceMessageId",status,trigger,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,\'completed\',\'user\',now())',
      [id(key), id("space"), botId, thread, id(person), id(`task-${key}`), id(`message-${key}`)],
    );
    return {
      id: id(key),
      spaceId: id("space"),
      botId,
      threadId: thread,
      userId: id(person),
      sourceMessageId: id(`message-${key}`),
      trigger: "user",
    } satisfies Run;
  }

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(fixture.db);
    const { id, owner } = fixture;
    // M, who sees the agent in full, writes in its activity chat.
    activity = await personRun("run-activity", "M", id("primary"), id("bot"));
    // H does not see that agent and works with one of its own, in a chat of its own.
    await owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,\'Other agent\',\'green\',now())',
      [id("bot-h"), id("space"), id("H")],
    );
    await owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES ($1,$2,$3,\'user\',$4,\'full\',NULL)',
      [id("grant-h-own"), id("space"), id("bot-h"), id("H")],
    );
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)',
      [id("chat-h"), id("space"), id("bot-h"), id("H")],
    );
    await owner.query(
      'INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,title) VALUES ($1,$2,$3,$4,\'H\',\'personal\',\'Chat of H\')',
      [id("chat-h"), id("space"), id("bot-h"), id("H")],
    );
    hidden = await personRun("run-h", "H", id("chat-h"), id("bot-h"));
  }, 120_000);

  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("starts from the fixture it describes: H cannot see the agent nor its activity chat", async () => {
    const { id } = fixture;
    const scope = { spaceId: id("space"), userId: id("H") };
    const [seen] = await runAsTenant(
      scope,
      () =>
        fixture.db.$queryRaw<Array<{ bot: boolean; thread: boolean; own: boolean }>>`
        SELECT koala_can_see_bot(${id("bot")}) AS bot,
          koala_can_see_thread(${id("primary")}) AS thread,
          koala_can_see_bot(${id("bot-h")}) AS own`,
    );
    expect(seen).toEqual({ bot: false, thread: false, own: true });
    const [primary] = await runAsSystem(
      "read how the activity chat is classified",
      () =>
        fixture.db.$queryRaw<Array<{ private: boolean }>>`
        SELECT koala_use_thread_private(${id("primary")}) AS private`,
    );
    // Today the activity chat is never a private chat, whoever sees the agent.
    expect(primary?.private).toBe(false);
  });

  it("keeps a note of the agent with who sees the agent", async () => {
    await runAsSystem("exercise remember from the activity chat", () =>
      memoryTools.remember!(toolContext(activity), call({ content: NOTE })),
    );
    expect(await prompt(fixture.runs.N)).toContain(NOTE);
    expect(await prompt(hidden)).not.toContain(NOTE);
    const scope = { spaceId: fixture.id("space"), userId: fixture.id("H") };
    const documents = await runAsTenant(scope, () => fixture.db.memoryDocument.findMany());
    expect(JSON.stringify(documents)).not.toContain(NOTE);
  });

  it("does not hand a fact of that chat to who cannot see the agent before a person approves", async () => {
    const request = {
      name: "save_shared_memory",
      args: { path: "activity-fact.md", content: SHARED },
    } as unknown as ToolRequest;
    const gate = await runAsSystem("exercise the publication gate", () =>
      koalaUsePreparePublication(toolContext(activity), request),
    );
    // The executor runs the tool at once unless the gate asked a person.
    if (gate === undefined && request.koalaUseConsent === undefined)
      await runAsSystem("exercise save_shared_memory from the activity chat", () =>
        memoryTools.save_shared_memory!(toolContext(activity), call(request.args)),
      );
    // Who sees the agent may have it; who does not must wait for a person.
    expect(await prompt(hidden)).not.toContain(SHARED);
  });
});
