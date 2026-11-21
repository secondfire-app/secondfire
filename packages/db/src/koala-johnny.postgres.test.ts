import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { koalaAccessForBot } from "./koala-access.js";
import {
  seedKoalaAgentGrant,
  seedKoalaCompanyAdmin,
  seedKoalaCompanyMember,
} from "./koala-access-fixtures.test-support.js";
import { createKoalaChatsService } from "./koala-chats-service.js";
import {
  KoalaJohnnyChatWaitError,
  KoalaJohnnyLimitError,
  KoalaJohnnyLoopError,
  koalaJohnnyAgents,
  koalaJohnnyCases,
  koalaJohnnyChatWaiting,
  koalaJohnnyCloseCase,
  koalaJohnnyComputers,
  koalaJohnnyEnable,
  koalaJohnnyMarkPerson,
  koalaJohnnyMayUse,
  koalaJohnnyModelDecisions,
  koalaJohnnyOpenCase,
  koalaJohnnyPassCase,
  koalaJohnnyPostQuietMessage,
  koalaJohnnyQueue,
  koalaJohnnyRead,
  koalaJohnnyTurnErrors,
  koalaJohnnyWrote,
} from "./koala-johnny.js";
import { provisionMessagingIdentity } from "./messaging/messaging.js";
import { createThreadMessageInTransaction } from "./threads/messages.js";

type Person = "owner" | "admin" | "member";
type Company = {
  spaceId: string;
  botId: string;
  threadId: string;
  johnnyId: string;
  failedRunId: string;
  people: Record<Person, string>;
};

/**
 * Johnny on PostgreSQL with the restricted runtime login: two invented companies, each with its
 * owner, an administrator, a member, an agent with a failed turn and Johnny. Only invented data.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala Johnny on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let one: Company;
  let two: Company;
  let three: Company;
  const as = <T>(
    company: Company,
    person: Person,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
    space = company.spaceId,
  ) => {
    const scope = { spaceId: space, userId: company.people[person] };
    return runAsTenant(scope, () => work(scope));
  };

  const seed = (label: string): Promise<Company> =>
    runAsSystem("test fixture: invented Johnny company", async () => {
      const identity = await provisionMessagingIdentity(db.prisma, {
        provider: "email",
        address: `${label}-${randomUUID()}@example.test`,
      });
      const space = await db.prisma.space.findUniqueOrThrow({ where: { id: identity.spaceId } });
      const people = { owner: identity.userId } as Record<Person, string>;
      for (const person of ["admin", "member"] as const) {
        const userId = randomUUID();
        await db.prisma.user.create({
          data: { id: userId, name: `${label} ${person}`, email: `${userId}@example.test` },
        });
        await seedKoalaCompanyMember(db.prisma, {
          spaceId: identity.spaceId,
          organizationId: space.organizationId,
          userId,
          role: "member",
        });
        if (person === "admin")
          await seedKoalaCompanyAdmin(db.prisma, { spaceId: identity.spaceId, userId });
        people[person] = userId;
      }
      // The members see the company's agent, never Johnny.
      await seedKoalaAgentGrant(db.prisma, { spaceId: identity.spaceId, botId: identity.botId });
      const johnny = await db.prisma.bot.create({
        data: {
          id: randomUUID(),
          spaceId: identity.spaceId,
          userId: people.admin,
          name: "Johnny",
          color: "#3366ff",
        },
      });
      const scope = {
        spaceId: identity.spaceId,
        botId: identity.botId,
        threadId: identity.threadId,
        userId: identity.userId,
      };
      const task = await db.prisma.task.create({
        data: { ...scope, prompt: "Invented task", status: "failed" },
      });
      const failed = await db.prisma.run.create({
        data: {
          ...scope,
          taskId: task.id,
          status: "failed",
          trigger: "user",
          error: `Errore inventato di ${label}`,
        },
      });
      await db.prisma.$executeRaw`INSERT INTO koala_model_decisions (id,"userId","spaceId","botId",
        purpose,"dataClass",destination,"requestedProvider","requestedModel",outcome,reason)
        VALUES (${randomUUID()},${identity.userId},${identity.spaceId},${identity.botId},'chat',
          'privato','remote','invented','invented-model','failed',${`motivo inventato ${label}`})`;
      return {
        spaceId: identity.spaceId,
        botId: identity.botId,
        threadId: identity.threadId,
        johnnyId: johnny.id,
        failedRunId: failed.id,
        people,
      };
    });

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    one = await seed("johnny-uno");
    two = await seed("johnny-due");
    three = await seed("johnny-tre");
    await as(one, "admin", (scope) => koalaJohnnyEnable(db.prisma, scope, one.johnnyId));
    await as(two, "owner", (scope) => koalaJohnnyEnable(db.prisma, scope, two.johnnyId));
  });
  afterAll(async () => {
    // A shared test database outlives this file: no agent stays marked as Johnny, or a later
    // suite that backfills access grants for every agent would meet Johnny's grant trigger.
    const companies = [one, two, three].filter(Boolean);
    if (db && companies.length)
      await runAsSystem(
        "test cleanup: Johnny marks",
        () =>
          db.prisma.$executeRaw`DELETE FROM koala_support_agents
          WHERE "botId" = ANY(${companies.map((company) => company.johnnyId)})`,
      );
    await db?.prisma.$disconnect();
  });

  it("exists only for the owner and the administrators", async () => {
    expect(await as(one, "owner", () => koalaJohnnyAgents(db.prisma))).toEqual([one.johnnyId]);
    expect(await as(one, "admin", () => koalaJohnnyAgents(db.prisma))).toEqual([one.johnnyId]);
    expect(await as(one, "member", () => koalaJohnnyAgents(db.prisma))).toEqual([]);
    expect(await as(one, "member", () => koalaJohnnyMayUse(db.prisma, one.johnnyId))).toBe(false);
    expect(await as(one, "admin", () => koalaJohnnyMayUse(db.prisma, one.johnnyId))).toBe(true);
    // Not Johnny: the company's other agent.
    expect(await as(one, "admin", () => koalaJohnnyMayUse(db.prisma, one.botId))).toBe(false);
    const member = await as(one, "member", (scope) =>
      koalaAccessForBot(db.prisma, scope, one.johnnyId),
    );
    expect(member.level).toBe("hidden");
    const admin = await as(one, "admin", (scope) =>
      koalaAccessForBot(db.prisma, scope, one.johnnyId),
    );
    expect(admin.level).toBe("full");
  });

  it("cannot be made visible to anyone else, nor made of an agent others already see", async () => {
    await expect(
      runAsSystem(
        "test: grant to Johnny",
        () =>
          db.prisma
            .$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
          VALUES (${randomUUID()},${one.spaceId},${one.johnnyId},'everyone','full')`,
      ),
    ).rejects.toThrow(/only the owner and administrators may see Johnny/);
    await expect(
      as(one, "admin", (scope) => koalaJohnnyEnable(db.prisma, scope, one.botId)),
    ).rejects.toThrow(/only the owner and administrators may see Johnny/);
    // A member cannot mark an agent as Johnny.
    await expect(
      as(one, "member", (scope) => koalaJohnnyEnable(db.prisma, scope, one.botId)),
    ).rejects.toThrow();
    expect(await as(one, "admin", () => koalaJohnnyAgents(db.prisma))).toEqual([one.johnnyId]);
  });

  it("reads only its own company", async () => {
    const turns = await as(one, "admin", () =>
      koalaJohnnyRead(db.prisma, (tx) => koalaJohnnyTurnErrors(tx, { max: 20 })),
    );
    expect(turns.map((turn) => turn.runId)).toEqual([one.failedRunId]);
    expect(turns[0]).toMatchObject({ status: "failed", error: "Errore inventato di johnny-uno" });
    // The other company's turn, asked for by id or by chat, stays invisible.
    for (const filter of [{ runId: two.failedRunId }, { threadId: two.threadId }]) {
      const seen = await as(one, "owner", () =>
        koalaJohnnyRead(db.prisma, (tx) => koalaJohnnyTurnErrors(tx, filter)),
      );
      expect(seen).toEqual([]);
    }
    const decisions = await as(one, "admin", () =>
      koalaJohnnyRead(db.prisma, (tx) => koalaJohnnyModelDecisions(tx, { max: 30 })),
    );
    expect(decisions.map((decision) => decision.reason)).toEqual(["motivo inventato johnny-uno"]);
    // No provider or model name is read.
    expect(Object.keys(decisions[0] ?? {})).not.toEqual(
      expect.arrayContaining(["requestedProvider", "requestedModel", "usedProvider", "usedModel"]),
    );
    const computers = await as(one, "admin", () =>
      koalaJohnnyRead(db.prisma, koalaJohnnyComputers),
    );
    expect(computers.map((computer) => computer.botId).sort()).toEqual(
      [one.botId, one.johnnyId].sort(),
    );
    const queue = await as(one, "admin", () => koalaJohnnyRead(db.prisma, koalaJohnnyQueue));
    expect(queue.failedLastHour).toBe(1);
  });

  it("is refused to whoever is not owner or administrator, and outside their company", async () => {
    await expect(
      as(one, "member", () =>
        koalaJohnnyRead(db.prisma, (tx) => koalaJohnnyTurnErrors(tx, { max: 20 })),
      ),
    ).rejects.toThrow();
    // The functions themselves answer nothing to a member, even called directly.
    const direct = await as(
      one,
      "member",
      () =>
        db.prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT (SELECT count(*) FROM koala_johnny_turn_errors(20)) +
          (SELECT count(*) FROM koala_johnny_model_decisions(30)) +
          (SELECT count(*) FROM koala_johnny_computers()) AS n`,
    );
    expect(Number(direct[0]?.n)).toBe(0);
    // The administrator of one company, with the other company in the context.
    await expect(
      as(
        one,
        "admin",
        () => koalaJohnnyRead(db.prisma, (tx) => koalaJohnnyTurnErrors(tx, { max: 20 })),
        two.spaceId,
      ),
    ).rejects.toThrow();
  });

  it("writes nothing: its reads run in a read-only transaction", async () => {
    await expect(
      as(one, "admin", () =>
        koalaJohnnyRead(
          db.prisma,
          (tx) =>
            tx.$queryRaw`UPDATE runs SET error = 'cambiato' WHERE id = ${one.failedRunId} RETURNING id`,
        ),
      ),
    ).rejects.toThrow(/read-only transaction/);
    const [run] = await runAsSystem(
      "test: read back",
      () =>
        db.prisma.$queryRaw<
          Array<{ error: string }>
        >`SELECT error FROM runs WHERE id = ${one.failedRunId}`,
    );
    expect(run?.error).toBe("Errore inventato di johnny-uno");
    const volatility = await runAsSystem(
      "test: function volatility",
      () =>
        db.prisma.$queryRaw<Array<{ name: string; volatile: string }>>`
        SELECT proname AS name, provolatile::text AS volatile FROM pg_proc
        WHERE proname IN ('koala_johnny_turn_errors','koala_johnny_model_decisions',
          'koala_johnny_computers','koala_johnny_queue','koala_johnny_manager',
          'koala_johnny_agents','koala_johnny_may_use','koala_johnny_is_agent')
        ORDER BY proname`,
    );
    expect(volatility).toHaveLength(8);
    expect(volatility.every((row) => row.volatile === "s")).toBe(true);
  });

  it("passes a case to the direction with an event, once per message, for managers only", async () => {
    const listener = new Client({ connectionString: process.env.DATABASE_URL! });
    await listener.connect();
    const heard: Array<{ topic: string; payload: string }> = [];
    listener.on("notification", (message) => {
      const envelope = JSON.parse(message.payload ?? "{}") as { topic: string; payload: string };
      if (envelope.topic?.startsWith("koala-support:")) heard.push(envelope);
    });
    await listener.query("LISTEN rakazo_events");
    try {
      const message = randomUUID();
      const passed = await as(one, "admin", (scope) =>
        koalaJohnnyPassCase(db.prisma, scope, {
          kind: "handoff",
          agentBotId: one.johnnyId,
          chatThreadId: one.threadId,
          chatBotId: one.botId,
          sourceMessageRef: message,
          summary: "Il turno fallisce: riassunto inventato.",
          checked: "Errori dei turni, registro.",
          turnRunRef: one.failedRunId,
          turnError: "Errore inventato di johnny-uno",
        }),
      );
      expect(passed.already).toBe(false);
      const again = await as(one, "admin", (scope) =>
        koalaJohnnyPassCase(db.prisma, scope, { kind: "handoff", sourceMessageRef: message }),
      );
      expect(again).toEqual({ id: passed.id, already: true });
      for (let i = 0; i < 50 && !heard.length; i++)
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(heard).toEqual([{ topic: `koala-support:${one.spaceId}`, payload: passed.id }]);
      const [seen] = await as(one, "owner", () => koalaJohnnyCases(db.prisma, { id: passed.id }));
      expect(seen).toMatchObject({ kind: "handoff", status: "open", turnRunRef: one.failedRunId });
      expect(await as(one, "member", () => koalaJohnnyCases(db.prisma, {}))).toEqual([]);
      expect(await as(two, "owner", () => koalaJohnnyCases(db.prisma, {}))).toEqual([]);
      await expect(
        as(one, "member", (scope) =>
          koalaJohnnyPassCase(db.prisma, scope, { kind: "handoff", summary: "x" }),
        ),
      ).rejects.toThrow();
      // Nobody passes a case in someone else's name.
      await expect(
        as(
          one,
          "admin",
          () =>
            db.prisma
              .$executeRaw`INSERT INTO koala_support_requests (id,"spaceId",kind,"requestedByUserId")
            VALUES (${randomUUID()},${one.spaceId},'handoff',${one.people.owner})`,
        ),
      ).rejects.toThrow(/for themselves/);
    } finally {
      await listener.end();
    }
  });

  it("limits the cases a person passes in an hour", async () => {
    const pass = () =>
      as(two, "admin", (scope) =>
        koalaJohnnyPassCase(db.prisma, scope, {
          kind: "handoff",
          sourceMessageRef: randomUUID(),
          summary: "Caso inventato.",
        }),
      );
    const [limits] = await runAsSystem(
      "test: limits",
      () =>
        db.prisma.$queryRaw<
          Array<{ per_person: number }>
        >`SELECT * FROM koala_support_request_limits()`,
    );
    for (let i = 0; i < (limits?.per_person ?? 0); i++) await pass();
    await expect(pass()).rejects.toBeInstanceOf(KoalaJohnnyLimitError);
    // Someone else of the same company still can, until the company's own limit.
    await as(two, "owner", (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, { kind: "handoff", summary: "Caso del titolare." }),
    );
  });

  it("lets anyone of the company call Johnny for themselves, never read the calls", async () => {
    const called = await as(one, "member", (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, {
        kind: "mention",
        chatThreadId: one.threadId,
        chatBotId: one.botId,
        summary: "@Johnny prova inventata",
        turnRunRef: one.failedRunId,
      }),
    );
    expect(await as(one, "member", () => koalaJohnnyCases(db.prisma, {}))).toEqual([]);
    const [seen] = await as(one, "admin", () => koalaJohnnyCases(db.prisma, { id: called.id }));
    expect(seen).toMatchObject({ kind: "mention", summary: "@Johnny prova inventata" });
    // A member still passes no other kind of case, and nobody calls in another company.
    await expect(
      as(one, "member", (scope) =>
        koalaJohnnyPassCase(db.prisma, scope, { kind: "handoff", summary: "x" }),
      ),
    ).rejects.toThrow();
    await expect(
      as(
        one,
        "member",
        (scope) => koalaJohnnyPassCase(db.prisma, scope, { kind: "mention", summary: "x" }),
        two.spaceId,
      ),
    ).rejects.toThrow();
  });

  /** The direction's answer when no turn can start: quiet words in the case's chat, then closed. */
  const answerQuietly = (company: Company, person: Person, id: string, text: string) =>
    as(company, person, async (scope) => {
      const chat = await koalaJohnnyOpenCase(db.prisma, scope, id);
      const posted = await db.prisma.$transaction((tx) =>
        koalaJohnnyPostQuietMessage(
          tx,
          scope,
          { threadId: chat.chatThreadId, botId: chat.chatBotId, groupId: chat.chatGroupId },
          [{ kind: "text", text }],
          `koala-johnny-answer:${id}`,
        ),
      );
      await koalaJohnnyCloseCase(db.prisma, scope, { id, text, messageId: posted.message.id });
      return { messageId: posted.message.id };
    });

  it("answers in the case's chat without waking the agent and closes the case", async () => {
    const passed = await as(one, "owner", (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, {
        kind: "mention",
        agentBotId: one.johnnyId,
        chatThreadId: one.threadId,
        chatBotId: one.botId,
        summary: "Johnny chiamato dalla chat inventata",
      }),
    );
    const before = await runAsSystem("test: runs before", () =>
      db.prisma.run.count({ where: { threadId: one.threadId } }),
    );
    // A person's case names no calling agent: in a group its answer stays quiet.
    expect(
      await as(one, "admin", (scope) => koalaJohnnyOpenCase(db.prisma, scope, passed.id)),
    ).toMatchObject({ chatBotId: one.botId, chatGroupId: null, callerBotId: null });
    await expect(answerQuietly(one, "member", passed.id, "Risposta inventata.")).rejects.toThrow();
    const answered = await answerQuietly(one, "admin", passed.id, "Risposta inventata.");
    const message = await runAsSystem("test: answer", () =>
      db.prisma.message.findUniqueOrThrow({ where: { id: answered.messageId } }),
    );
    expect(message).toMatchObject({
      threadId: one.threadId,
      role: "user",
      authorUserId: one.people.admin,
      runId: null,
    });
    const after = await runAsSystem("test: runs after", () =>
      db.prisma.run.count({ where: { threadId: one.threadId } }),
    );
    expect(after).toBe(before);
    const [closed] = await as(one, "owner", () => koalaJohnnyCases(db.prisma, { id: passed.id }));
    expect(closed?.status).toBe("closed");
    await expect(answerQuietly(one, "admin", passed.id, "Di nuovo.")).rejects.toThrow(
      /already closed/,
    );
    // A case is closed once, by who answers it.
    await expect(
      as(one, "owner", (scope) =>
        koalaJohnnyCloseCase(db.prisma, scope, {
          id: passed.id,
          text: "x",
          messageId: answered.messageId,
        }),
      ),
    ).rejects.toThrow(/already closed/);
  });

  /** A message written in a company's chat by one of its people. */
  const writeMessage = (company: Company, person: Person, text: string) =>
    runAsSystem("test fixture: invented message", () =>
      db.prisma.$transaction((tx) =>
        createThreadMessageInTransaction(tx, {
          threadId: company.threadId,
          role: "user",
          authorUserId: company.people[person],
          blocks: [{ kind: "text", text }],
        }),
      ),
    );
  const agentCall = (company: Company, person: Person, sourceMessageRef: string | null) =>
    as(company, person, (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, {
        kind: "agent",
        callerBotId: company.botId,
        chatThreadId: company.threadId,
        chatBotId: company.botId,
        sourceMessageRef,
        summary: "Il computer non parte: chiamata inventata di un agente.",
        checked: "chat dell'agente · prove: errore inventato",
      }),
    );

  it("lets an agent call Johnny for the person of the turn, once per chat every 10 minutes", async () => {
    const message = await writeMessage(three, "member", "Puoi controllare il computer?");
    const called = await agentCall(three, "member", message.id);
    expect(called.already).toBe(false);
    const [seen] = await as(three, "admin", () => koalaJohnnyCases(db.prisma, { id: called.id }));
    const bot = await runAsSystem("test: bot name", () =>
      db.prisma.bot.findUniqueOrThrow({ where: { id: three.botId } }),
    );
    expect(seen).toMatchObject({
      kind: "agent",
      status: "open",
      callerBotId: three.botId,
      callerName: bot.name,
      requestedByUserId: three.people.member,
      chatThreadId: three.threadId,
    });
    // The answer knows an agent opened the case: it wakes the chat even in a group.
    expect(
      await as(three, "admin", (scope) => koalaJohnnyOpenCase(db.prisma, scope, called.id)),
    ).toMatchObject({ callerBotId: three.botId });
    // The person who started the turn still reads no case.
    expect(await as(three, "member", () => koalaJohnnyCases(db.prisma, {}))).toEqual([]);
    // Again from the same chat, from another message, within 10 minutes: refused.
    const later = await writeMessage(three, "owner", "Ancora niente?");
    await expect(agentCall(three, "owner", later.id)).rejects.toBeInstanceOf(
      KoalaJohnnyChatWaitError,
    );
    const [window] = await runAsSystem(
      "test: chat window",
      () =>
        db.prisma.$queryRaw<
          Array<{ minutes: number }>
        >`SELECT extract(epoch FROM koala_support_chat_window()) / 60 AS minutes`,
    );
    expect(Number(window?.minutes)).toBe(10);
    // An agent of another company is never the caller.
    await expect(
      as(three, "member", (scope) =>
        koalaJohnnyPassCase(db.prisma, scope, {
          kind: "agent",
          callerBotId: one.botId,
          chatThreadId: three.threadId,
          summary: "x",
        }),
      ),
    ).rejects.toThrow(/not of this company/);
  });

  it("never lets an agent call Johnny in answer to Johnny", async () => {
    // Only an owner or administrator becomes Johnny, and only themselves.
    await expect(
      as(three, "member", (scope) => koalaJohnnyMarkPerson(db.prisma, scope)),
    ).rejects.toThrow();
    await as(three, "admin", (scope) => koalaJohnnyMarkPerson(db.prisma, scope));
    await as(three, "admin", (scope) => koalaJohnnyMarkPerson(db.prisma, scope));
    const fromJohnny = await writeMessage(three, "admin", "Sono Johnny: riprova adesso.");
    const fromMember = await writeMessage(three, "member", "Grazie.");
    expect(await as(three, "member", () => koalaJohnnyWrote(db.prisma, fromJohnny.id))).toBe(true);
    expect(await as(three, "member", () => koalaJohnnyWrote(db.prisma, fromMember.id))).toBe(false);
    // Another company asking about the message learns nothing.
    expect(await as(one, "member", () => koalaJohnnyWrote(db.prisma, fromJohnny.id))).toBe(false);
    await expect(agentCall(three, "member", fromJohnny.id)).rejects.toBeInstanceOf(
      KoalaJohnnyLoopError,
    );
    // The answer to a case counts as Johnny's too, whoever wrote it.
    const passed = await as(three, "owner", (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, {
        kind: "mention",
        summary: "@Johnny caso inventato",
      }),
    );
    const answer = await writeMessage(three, "owner", "Risposta inventata della regia.");
    await as(three, "owner", (scope) =>
      koalaJohnnyCloseCase(db.prisma, scope, {
        id: passed.id,
        text: "Risposta inventata della regia.",
        messageId: answer.id,
      }),
    );
    expect(await as(three, "member", () => koalaJohnnyWrote(db.prisma, answer.id))).toBe(true);
    await expect(agentCall(three, "owner", answer.id)).rejects.toBeInstanceOf(KoalaJohnnyLoopError);
  });

  it("lets an agent and its chats be deleted, clearing only the cases' references", async () => {
    const extra = await runAsSystem("test fixture: an agent to delete", async () => {
      const bot = await db.prisma.bot.create({
        data: {
          id: randomUUID(),
          spaceId: three.spaceId,
          userId: three.people.owner,
          name: "Agente da togliere",
          color: "#33aa66",
        },
      });
      const thread = await db.prisma.thread.create({
        data: {
          spaceId: three.spaceId,
          botId: bot.id,
          userId: three.people.owner,
          isPrimary: false,
        },
      });
      return { botId: bot.id, threadId: thread.id };
    });
    const called = await as(three, "member", (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, {
        kind: "agent",
        callerBotId: extra.botId,
        chatThreadId: extra.threadId,
        chatBotId: extra.botId,
        summary: "Chiamata inventata di un agente che sarà tolto.",
      }),
    );
    const mention = await as(three, "admin", (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, {
        kind: "mention",
        chatBotId: extra.botId,
        summary: "@Johnny caso inventato su un agente che sarà tolto",
      }),
    );
    await as(three, "admin", (scope) =>
      koalaJohnnyCloseCase(db.prisma, scope, {
        id: mention.id,
        text: "Risposta inventata.",
        messageId: randomUUID(),
      }),
    );
    await runAsSystem("test: delete the agent and its chat", () =>
      db.prisma.bot.delete({ where: { id: extra.botId } }),
    );
    const rows = await runAsSystem(
      "test: cases after the deletion",
      () =>
        db.prisma.$queryRaw<
          Array<{
            id: string;
            status: string;
            callerBotId: string | null;
            callerName: string | null;
            chatBotId: string | null;
            chatThreadId: string | null;
            summary: string;
          }>
        >`SELECT id, status, "callerBotId", "callerName", "chatBotId", "chatThreadId", summary
          FROM koala_support_requests WHERE id IN (${called.id}, ${mention.id}) ORDER BY status DESC`,
    );
    expect(rows).toEqual([
      expect.objectContaining({
        id: called.id,
        status: "open",
        callerBotId: null,
        callerName: "Agente da togliere",
        chatBotId: null,
        chatThreadId: null,
        summary: "Chiamata inventata di un agente che sarà tolto.",
      }),
      expect.objectContaining({ id: mention.id, status: "closed", chatBotId: null }),
    ]);
    // Clearing a reference is the only change a case takes besides closing.
    await expect(
      runAsSystem(
        "test: change a case",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_support_requests SET summary = 'cambiato' WHERE id = ${called.id}`,
      ),
    ).rejects.toThrow(/does not change/);
    await expect(
      runAsSystem(
        "test: reopen a case",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_support_requests SET status = 'open', "closedAt" = NULL WHERE id = ${mention.id}`,
      ),
    ).rejects.toThrow();
  });

  it("asks the agent's owner, never Johnny, for an approval in a turn Johnny started", async () => {
    // In company three the administrator is Johnny (marked earlier); the agent is the owner's.
    const ask = async (person: Person, text: string) =>
      runAsSystem("test fixture: a run waiting on an approval", async () => {
        const message = await db.prisma.$transaction((tx) =>
          createThreadMessageInTransaction(tx, {
            threadId: three.threadId,
            role: "user",
            authorUserId: three.people[person],
            blocks: [{ kind: "text", text }],
          }),
        );
        const scope = {
          spaceId: three.spaceId,
          botId: three.botId,
          threadId: three.threadId,
          userId: three.people[person],
        };
        const task = await db.prisma.task.create({
          data: { ...scope, prompt: text, status: "running" },
        });
        const run = await db.prisma.run.create({
          data: {
            ...scope,
            taskId: task.id,
            status: "waiting_input",
            trigger: "user",
            sourceMessageId: message.id,
          },
        });
        const effect = await db.prisma.externalEffect.create({
          data: {
            spaceId: three.spaceId,
            runId: run.id,
            kind: "remember",
            idempotencyKey: randomUUID(),
            status: "intended",
            request: { content: "Lezione inventata." },
          },
        });
        const [opened] = await db.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT koala_pending_approval_open(${effect.id}, ${message.id}, NULL::bigint) AS id`;
        const [pending] = await db.prisma.$queryRaw<Array<{ askedUserId: string }>>`
          SELECT "askedUserId" FROM koala_pending_approvals WHERE id = ${opened!.id}`;
        const [owner] = await db.prisma.$queryRaw<Array<{ owner: string | null }>>`
          SELECT koala_johnny_turn_owner(${run.id}) AS owner`;
        return { askedUserId: pending?.askedUserId, owner: owner?.owner ?? null };
      });
    expect(await ask("admin", "Sono Johnny: ecco come si fa.")).toEqual({
      askedUserId: three.people.owner,
      owner: three.people.owner,
    });
    expect(await ask("member", "Una domanda di una persona.")).toEqual({
      askedUserId: three.people.member,
      owner: null,
    });
  });

  it("keeps the agent's real name and refuses a calling agent on other kinds of case", async () => {
    const id = randomUUID();
    await as(
      two,
      "member",
      (scope) =>
        db.prisma.$executeRaw`INSERT INTO koala_support_requests (id,"spaceId",kind,"callerBotId",
        "callerName","chatThreadId","requestedByUserId",summary)
        VALUES (${id},${two.spaceId},'agent',${two.botId},'Nome falso',${two.threadId},
          ${scope.userId},'x')`,
    );
    const [row] = await runAsSystem(
      "test: caller name",
      () =>
        db.prisma.$queryRaw<
          Array<{ callerName: string; name: string }>
        >`SELECT r."callerName", b.name FROM koala_support_requests r JOIN bots b ON b.id = r."callerBotId"
          WHERE r.id = ${id}`,
    );
    expect(row?.callerName).toBe(row?.name);
    await expect(
      as(two, "member", (scope) =>
        koalaJohnnyPassCase(db.prisma, scope, {
          kind: "mention",
          callerBotId: two.botId,
          summary: "x",
        }),
      ),
    ).rejects.toThrow(/only an agent case names a calling agent/);
  });

  // Collaudo 21/11/2026: the call window of a chat, read for a member who cannot read the cases.
  it("tells a member's turn whether its chat called Johnny in the last 10 minutes", async () => {
    const chats = createKoalaChatsService(db.prisma);
    const member = { spaceId: three.spaceId, userId: three.people.member };
    const { threadId } = await chats.create(member, {
      botId: three.botId,
      clientNonce: randomUUID(),
    });
    const quiet = await chats.create(member, { botId: three.botId, clientNonce: randomUUID() });
    await as(three, "member", (scope) =>
      koalaJohnnyPassCase(db.prisma, scope, {
        kind: "mention",
        chatThreadId: threadId,
        chatBotId: three.botId,
        summary: "@Johnny prova inventata",
        checked: "chat di prova",
      }),
    );
    expect(
      await as(three, "member", () => koalaJohnnyChatWaiting(db.prisma, three.spaceId, threadId)),
    ).toBe(true);
    expect(
      await as(three, "member", () =>
        koalaJohnnyChatWaiting(db.prisma, three.spaceId, quiet.threadId),
      ),
    ).toBe(false);
  });
});
