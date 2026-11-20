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
import {
  KoalaJohnnyLimitError,
  koalaJohnnyAgents,
  koalaJohnnyAnswerCase,
  koalaJohnnyCases,
  koalaJohnnyComputers,
  koalaJohnnyEnable,
  koalaJohnnyMayUse,
  koalaJohnnyModelDecisions,
  koalaJohnnyPassCase,
  koalaJohnnyQueue,
  koalaJohnnyRead,
  koalaJohnnyTurnErrors,
} from "./koala-johnny.js";
import { provisionMessagingIdentity } from "./messaging/messaging.js";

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
    await as(one, "admin", (scope) => koalaJohnnyEnable(db.prisma, scope, one.johnnyId));
    await as(two, "owner", (scope) => koalaJohnnyEnable(db.prisma, scope, two.johnnyId));
  });
  afterAll(async () => {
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
    await expect(
      as(one, "member", (scope) =>
        koalaJohnnyAnswerCase(db.prisma, scope, { id: passed.id, text: "Risposta inventata." }),
      ),
    ).rejects.toThrow();
    const answered = await as(one, "admin", (scope) =>
      koalaJohnnyAnswerCase(db.prisma, scope, { id: passed.id, text: "Risposta inventata." }),
    );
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
    await expect(
      as(one, "admin", (scope) =>
        koalaJohnnyAnswerCase(db.prisma, scope, { id: passed.id, text: "Di nuovo." }),
      ),
    ).rejects.toThrow(/already closed/);
  });
});
