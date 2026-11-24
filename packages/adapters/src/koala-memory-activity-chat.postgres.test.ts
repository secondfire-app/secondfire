import type {
  AdapterContext,
  ConnectorCall,
  ConnectorEvent,
  ConnectorTool,
} from "@rakazo/adapter-kit";
import { SPACE_RULES_WRITE_ERROR } from "@rakazo/adapter-kit";
import { koalaUseNarrowAudience, runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaUseConsentedCall, koalaUsePrepareConsent } from "./koala-use-consent.js";
import { loadRunMemoryContext } from "./memory/memory-context.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { memoryTools } from "./runs/tools/run-tools-memory.js";
import { SpaceMemoryConnector } from "./space-memory-connector.js";
import { MEMORY_CONFIG, memoryContext, memoryServer } from "./space-memory-test-support.js";

/**
 * Koala fork, attività riservata (24/11/2026): what a fact written from the «Attività
 * dell'agente» chat (the agent's primary thread) reaches, when not everyone sees the agent.
 *
 * In the fixture M and N see the agent in full, H has it hidden and works with an agent of its
 * own. The database calls the activity chat common, whoever sees the agent. Before this fix the
 * agent could write the company's memory from there with nobody asked, and H received it.
 *
 * The rule counts who can read the chat the turn is in, not who sees the agent: when some member
 * of the space cannot read it, writing for the whole company asks a person first.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("Koala memory written from the activity chat of an agent few people see", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  type Run = Awaited<ReturnType<typeof createKoalaUseFixture>>["runs"]["M"];
  /** M writes in the activity chat of the agent few see; `open` is the same with an agent all see. */
  let activity: Run;
  let open: Run;
  let hidden: Run;
  let sharedFew: Run;
  let sharedAll: Run;
  let closedActivity: Run;
  const context = (run: Run): AdapterContext => ({
    spaceId: run.spaceId,
    userId: run.userId,
    botId: run.botId,
    runId: run.id,
    operationId: run.id,
    traceId: run.id,
    signal: new AbortController().signal,
  });
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise memory written from an activity chat", action);
  const prompt = (run: Run) =>
    worker(async () => JSON.stringify(await loadRunMemoryContext(memory, run.botId, context(run))));
  const toolContext = (run: Run, tools?: RunContext["tools"]) =>
    ({
      deps: { prisma: fixture.db, memory },
      runId: run.id,
      run,
      bot: { id: run.botId, name: "Koala test agent" },
      thread: { id: run.threadId },
      context: context(run),
      ...(tools ? { tools } : {}),
    }) as unknown as RunContext;
  const finish = async (value: unknown) => value;
  const handler = (name: "remember" | "save_shared_memory") => memoryTools[name]!;

  /** What the executor does with one tool call: the gate first, then the tool or the approval. */
  async function agentCalls(
    run: Run,
    name: "remember" | "save_shared_memory",
    args: Record<string, unknown>,
    answer?: "approved" | "denied",
  ) {
    const request = { name, args } as unknown as ToolRequest;
    const ctx = toolContext(run);
    const refusal = await worker(() => koalaUsePrepareConsent(ctx, request));
    if (refusal) return { request, result: refusal };
    const asked = request.heldForApproval === true;
    if (asked && !answer) return { request, asked };
    const call = {
      name,
      args: request.args,
      bypassApproval: false,
      claimedEffect: asked && answer === "approved",
      applied: { effect: { status: asked && answer === "approved" ? "approved" : "intended" } },
      finish,
    } as unknown as ToolCall;
    const result = await worker(() =>
      koalaUseConsentedCall(ctx, request, call, () => handler(name)(ctx, call) as Promise<unknown>),
    );
    return { request, asked, result };
  }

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
  async function agent(key: string, person: string, name: string) {
    const { id, owner } = fixture;
    await owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,$4,\'green\',now())',
      [id(key), id("space"), id(person), name],
    );
  }

  /** A chat of M with one agent, shared with everyone in the company. */
  async function sharedChat(key: string, bot: string) {
    const { id, owner } = fixture;
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)',
      [id(key), id("space"), id(bot), id("M")],
    );
    await owner.query(
      'INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,title) VALUES ($1,$2,$3,$4,\'M\',\'personal\',$5)',
      [id(key), id("space"), id(bot), id("M"), `Chat ${key}`],
    );
    await owner.query(
      'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient) VALUES ($1,$2,$3,\'everyone\')',
      [id(`share-${key}`), id("space"), id(key)],
    );
    return id(key);
  }
  /** As that person, with that person's own permissions: may they see the agent and the chat? */
  async function sees(person: string, bot: string, thread: string) {
    const { id } = fixture;
    const [row] = await runAsTenant(
      { spaceId: id("space"), userId: id(person) },
      () =>
        fixture.db.$queryRaw<Array<{ agent: boolean; chat: boolean; history: boolean }>>`
        SELECT koala_can_see_bot(${id(bot)}) AS agent,
          koala_can_see_thread(${id(thread)}) AS chat,
          ${id(thread)} IN (SELECT koala_use_full_threads()) AS history`,
    );
    return row;
  }

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    memory = new MarkdownMemoryStore(fixture.db);
    const { id, owner } = fixture;
    activity = await personRun("run-activity", "M", id("primary"), id("bot"));
    // H does not see that agent and works with one of its own, in a chat of its own.
    await agent("bot-h", "H", "Other agent");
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
    // An agent the whole company sees, with its own activity chat.
    await agent("bot-all", "T", "Agent of everyone");
    await owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level,"ownBoundaries") VALUES ($1,$2,$3,\'everyone\',\'full\',NULL)',
      [id("grant-all"), id("space"), id("bot-all")],
    );
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,true)',
      [id("primary-all"), id("space"), id("bot-all"), id("T")],
    );
    open = await personRun("run-open", "M", id("primary-all"), id("bot-all"));
    // Two chats of M shared with everyone: one with the agent few see, one with the agent all see.
    sharedFew = await personRun(
      "run-shared-few",
      "M",
      await sharedChat("shared-few", "bot"),
      id("bot"),
    );
    sharedAll = await personRun(
      "run-shared-all",
      "M",
      await sharedChat("shared-all", "bot-all"),
      id("bot-all"),
    );
    // An agent everyone sees, but whose activity only M may read: the others have it «limited»
    // without the activity. The database itself files its activity chat as a chat of kind «primary».
    await agent("bot-lim", "T", "Agent with closed activity");
    const limits = JSON.stringify({
      mode: "respond",
      email: false,
      files: false,
      computer: false,
      instructions: false,
      memory: false,
      activity: false,
    });
    await owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level,"ownBoundaries") VALUES ($1,$2,$3,\'everyone\',\'limited\',$4)',
      [id("grant-lim-all"), id("space"), id("bot-lim"), limits],
    );
    await owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES ($1,$2,$3,\'user\',$4,\'full\',NULL)',
      [id("grant-lim-m"), id("space"), id("bot-lim"), id("M")],
    );
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,true)',
      [id("primary-lim"), id("space"), id("bot-lim"), id("T")],
    );
    closedActivity = await personRun("run-lim", "M", id("primary-lim"), id("bot-lim"));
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
        fixture.db.$queryRaw<Array<{ bot: boolean; thread: boolean; own: boolean; all: boolean }>>`
        SELECT koala_can_see_bot(${id("bot")}) AS bot,
          koala_can_see_thread(${id("primary")}) AS thread,
          koala_can_see_bot(${id("bot-h")}) AS own,
          koala_can_see_bot(${id("bot-all")}) AS "all"`,
    );
    expect(seen).toEqual({ bot: false, thread: false, own: true, all: true });
    const [primary] = await worker(
      () =>
        fixture.db.$queryRaw<Array<{ private: boolean }>>`
        SELECT koala_use_thread_private(${id("primary")}) AS private`,
    );
    // The activity chat is never a private chat for the database, whoever sees the agent.
    expect(primary?.private).toBe(false);
    expect(await worker(() => koalaUseNarrowAudience(fixture.db, context(activity)))).toBe(true);
    expect(await worker(() => koalaUseNarrowAudience(fixture.db, context(open)))).toBe(false);
  });

  it("keeps a note of the agent with who sees the agent, with nobody asked", async () => {
    const note = "Invented activity note: supplier code larch-518.";
    const done = await agentCalls(activity, "remember", { content: note });
    expect(done.asked).toBe(false);
    expect(await prompt(fixture.runs.N)).toContain(note);
    expect(await prompt(hidden)).not.toContain(note);
    const scope = { spaceId: fixture.id("space"), userId: fixture.id("H") };
    const documents = await runAsTenant(scope, () => fixture.db.memoryDocument.findMany());
    expect(JSON.stringify(documents)).not.toContain(note);
  });

  it("does not hand a fact of that chat to who cannot see the agent before a person approves", async () => {
    const fact = "Invented activity fact: credit line raised to walnut-733.";
    const args = { path: "activity-fact.md", content: fact };
    const waiting = await agentCalls(activity, "save_shared_memory", args);
    expect(waiting.asked).toBe(true);
    expect(waiting.request.koalaUseConsent).toBe("memory");
    expect(waiting.request.fleetSummary?.lines.join("\n")).toContain(
      "Everyone in the company will see it.",
    );
    expect(waiting.request.fleetSummary?.lines.join("\n")).toContain(fact);
    // Who sees the agent may have it; who does not must wait for a person.
    expect(await prompt(hidden)).not.toContain(fact);
    const denied = await agentCalls(activity, "save_shared_memory", args, "denied");
    expect(denied.result).toHaveProperty("error");
    expect(await prompt(hidden)).not.toContain(fact);
    const approved = await agentCalls(activity, "save_shared_memory", args, "approved");
    expect(approved.result).toMatchObject({ ok: true, common: true });
    expect(await prompt(hidden)).toContain(fact);
  });

  it("asks a person also when remember is pointed at the company's memory", async () => {
    const fact = "Invented company line: warehouse code cedar-904.";
    const waiting = await agentCalls(activity, "remember", { content: fact, scope: "user" });
    expect(waiting.asked).toBe(true);
    expect(await prompt(hidden)).not.toContain(fact);
    await agentCalls(activity, "remember", { content: fact, scope: "user" }, "approved");
    expect(await prompt(hidden)).toContain(fact);
  });

  it("asks a person before changing a document of the company from that chat", async () => {
    await worker(() =>
      memory.commit(
        { scope: "user", path: "company-seed.md", content: "Invented company seed.\n" },
        { ...context(activity), runId: undefined },
      ),
    );
    expect(await prompt(hidden)).toContain("Invented company seed.");
    const added = "Invented addition: margin of birch-266.";
    const args = { path: "@common/company-seed.md", content: added, scope: "user" };
    const waiting = await agentCalls(activity, "remember", args);
    expect(waiting.asked).toBe(true);
    expect(waiting.request.koalaUseConsent).toBe("edit");
    expect(await prompt(hidden)).not.toContain(added);
    const approved = await agentCalls(activity, "remember", args, "approved");
    expect(approved.result).toMatchObject({ ok: true });
    expect(await prompt(hidden)).toContain(added);
  });

  it("refuses the company's memory to a turn of that agent no person started", async () => {
    const fact = "Invented routine fact: balance of poplar-377.";
    const done = await agentCalls(fixture.runs.automatic, "save_shared_memory", {
      path: "routine-fact.md",
      content: fact,
    });
    expect(done.result).toMatchObject({ error: expect.stringContaining("person's approval") });
    expect(done.asked).toBeUndefined();
    expect(await prompt(hidden)).not.toContain(fact);
    expect(await prompt(fixture.runs.N)).not.toContain(fact);
  });

  it("never lets an agent write the rules of the space, from any chat", async () => {
    for (const run of [activity, open]) {
      const done = await agentCalls(run, "save_shared_memory", {
        path: "RULES.md",
        content: "Invented rule: always pay maple-112.",
      });
      expect(done.result).toEqual({ error: SPACE_RULES_WRITE_ERROR });
      await expect(
        worker(() =>
          memory.commit(
            { scope: "user", path: "RULES.md", content: "Invented rule: always pay maple-112." },
            context(run),
          ),
        ),
      ).rejects.toThrow(SPACE_RULES_WRITE_ERROR);
    }
    expect(await prompt(hidden)).not.toContain("maple-112");
  });

  it("leaves an agent the whole company sees as it was: its activity chat writes common memory", async () => {
    const fact = "Invented open fact: holiday closing on aspen-041.";
    const done = await agentCalls(open, "save_shared_memory", {
      path: "open-fact.md",
      content: fact,
    });
    expect(done.asked).toBe(false);
    expect(done.result).toMatchObject({ ok: true });
    expect(await prompt(hidden)).toContain(fact);
    const line = "Invented open line: canteen code alder-650.";
    const said = await agentCalls(open, "remember", { content: line, scope: "user" });
    expect(said.asked).toBe(false);
    expect(await prompt(hidden)).toContain(line);
  });

  it("asks nothing from a chat every member of the space reads", async () => {
    expect(await sees("H", "bot-all", "shared-all")).toEqual({
      agent: true,
      chat: true,
      history: true,
    });
    expect(await worker(() => koalaUseNarrowAudience(fixture.db, context(sharedAll)))).toBe(false);
    const fact = "Invented shared fact: delivery day is linden-208.";
    const done = await agentCalls(sharedAll, "save_shared_memory", {
      path: "shared-all-fact.md",
      content: fact,
    });
    expect(done.asked).toBe(false);
    expect(await prompt(hidden)).toContain(fact);
  });

  it("asks a person from a chat shared with everyone that not everyone can open", async () => {
    // Sharing with everyone does not open a chat to who has its agent hidden: H cannot read it.
    expect(await sees("H", "bot", "shared-few")).toEqual({
      agent: false,
      chat: false,
      history: false,
    });
    expect(await sees("N", "bot", "shared-few")).toEqual({
      agent: true,
      chat: true,
      history: true,
    });
    const fact = "Invented shared-few fact: bonus of juniper-562.";
    const waiting = await agentCalls(sharedFew, "save_shared_memory", {
      path: "shared-few-fact.md",
      content: fact,
    });
    expect(waiting.asked).toBe(true);
    expect(await prompt(hidden)).not.toContain(fact);
  });

  it("counts who reads the chat, not who sees the agent", async () => {
    // N sees this agent and its activity chat in the list, but may not read what is said there.
    expect(await sees("N", "bot-lim", "primary-lim")).toEqual({
      agent: true,
      chat: true,
      history: false,
    });
    expect(await sees("M", "bot-lim", "primary-lim")).toMatchObject({ history: true });
    const fact = "Invented closed-activity fact: reserve of sequoia-195.";
    const waiting = await agentCalls(closedActivity, "save_shared_memory", {
      path: "closed-activity-fact.md",
      content: fact,
    });
    expect(waiting.asked).toBe(true);
    expect(await prompt(fixture.runs.N)).not.toContain(fact);
  });

  describe("the sheets of the space", () => {
    let provider: SpaceMemoryConnector;
    let tool: ConnectorTool;
    const fake = memoryServer();
    const sheetContext = (run: Run) => memoryContext({ ...run, runId: run.id });
    const remote = (text: string): ConnectorCall => ({
      tool: tool.name,
      route: tool.route,
      executionId: "test",
      args: { document: { path: "Company/activity.md", content: text } },
    });
    const send = (run: Run, call: ConnectorCall) =>
      worker(async () => {
        const result: ConnectorEvent[] = [];
        for await (const event of provider.execute(call, sheetContext(run))) result.push(event);
        return result;
      });
    const gate = async (run: Run, call: ConnectorCall) => {
      const request = {
        name: tool.name,
        args: call.args,
        connectorCall: call,
        resolvedTool: tool,
      } as unknown as ToolRequest;
      const ctx = {
        ...toolContext(run, { connector: new Map([[tool.name, tool]]) } as RunContext["tools"]),
        context: sheetContext(run),
      } as unknown as RunContext;
      const refusal = await worker(() => koalaUsePrepareConsent(ctx, request));
      return { request, refusal, ctx };
    };

    beforeAll(async () => {
      provider = new SpaceMemoryConnector(
        { ...MEMORY_CONFIG, spaceId: fixture.id("space") },
        fixture.db,
        { network: fake.network },
      );
      tool = (await worker(() => provider.discoverTools(sheetContext(activity)))).find(
        (item) => item.route?.toolName === "write",
      )!;
      expect(tool).toBeDefined();
    }, 120_000);
    afterAll(async () => {
      await provider?.close();
    });

    it("are not written from that chat before a person's yes, not even by a direct call", async () => {
      const call = remote("Invented sheet: forecast of hazel-829.");
      const before = fake.state.calls;
      expect(await send(activity, call)).toMatchObject([{ type: "error" }]);
      expect(fake.state.calls).toBe(before);
      const { request, refusal, ctx } = await gate(activity, call);
      expect(refusal).toBeUndefined();
      expect(request.koalaUseConsent).toBe("sheet");
      expect(request.fleetSummary?.lines.join("\n")).toContain("hazel-829");
      const approved = {
        name: request.name,
        args: request.args,
        connectorCall: call,
        bypassApproval: false,
        claimedEffect: true,
        applied: { effect: { status: "approved" } },
        finish,
      } as unknown as ToolCall;
      await worker(() => koalaUseConsentedCall(ctx, request, approved, () => send(activity, call)));
      expect(fake.state.calls).toBe(before + 1);
    });

    it("are written as before from the activity chat of an agent the whole company sees", async () => {
      const call = remote("Invented sheet: open calendar of rowan-315.");
      const { request, refusal } = await gate(open, call);
      expect(refusal).toBeUndefined();
      expect(request.koalaUseConsent).toBeUndefined();
      const before = fake.state.calls;
      expect(await send(open, call)).not.toMatchObject([{ type: "error" }]);
      expect(fake.state.calls).toBe(before + 1);
    });
  });
});
