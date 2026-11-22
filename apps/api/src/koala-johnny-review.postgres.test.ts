import { randomUUID } from "node:crypto";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  createKoalaChatsService,
  createThreadEvents,
  installSecurityEventStore,
  KOALA_JOHNNY_READY,
  koalaJohnnyMarkPerson,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import {
  seedKoalaCompanyAdmin,
  seedKoalaCompanyMember,
} from "@rakazo/db/koala-access-fixtures-test-support";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: with the space switch on, Johnny's
 * account, and only it, reads the space's chats, private ones included, in read only, through
 * koalaJohnny/readChat and the daily report koalaJohnny/reviewDay. Every chat read leaves a row
 * in the security log. Invented people, agents and turns; restricted runtime login.
 */
describe.skipIf(!enabled)("Johnny reads the chats to find errors (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let owner: Actor;
  let johnny: Actor;
  let member: Actor;
  let admin: Actor;
  let other: Actor;
  let botId: string;
  let otherThreadId: string;
  let deps: RouterDeps;
  const people: string[] = [];

  beforeAll(() => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    installSecurityEventStore(prisma);
    close = async () => {
      installSecurityEventStore(undefined);
      await prisma.$disconnect();
      await db.pool.end();
    };
  });

  const person = async (spaceId: string, name: string, role: "member" | "admin") => {
    const space = await system.space.findUniqueOrThrow({ where: { id: spaceId } });
    const id = randomUUID();
    people.push(id);
    await system.user.create({ data: { id, name, email: `${id}@example.test`, locale: "it" } });
    await seedKoalaCompanyMember(prisma, {
      spaceId,
      organizationId: space.organizationId,
      userId: id,
      role: "member",
    });
    if (role === "admin") await seedKoalaCompanyAdmin(prisma, { spaceId, userId: id });
    return { spaceId, userId: id } as Actor;
  };

  beforeEach(async () => {
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address: `revisore-${randomUUID()}` }),
    );
    const elsewhere = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address: `altro-${randomUUID()}` }),
    );
    botId = identity.botId;
    owner = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
    other = { spaceId: elsewhere.spaceId, userId: elsewhere.userId } as Actor;
    otherThreadId = elsewhere.threadId;
    await system.user.update({ where: { id: owner.userId }, data: { locale: "it" } });
    johnny = await person(owner.spaceId, "Johnny", "admin");
    member = await person(owner.spaceId, "Membro Inventato", "member");
    admin = await person(owner.spaceId, "Amministratore Inventato", "admin");
    // An administrator who follows the cases is not Johnny for reading.
    await runAsTenant(admin, () => koalaJohnnyMarkPerson(prisma, admin));
    deps = {
      prisma,
      events: createThreadEvents(prisma),
      jobs: { enqueue: vi.fn(), cancel: vi.fn(), close: async () => undefined },
      secrets: { load: vi.fn() },
      sandbox: {},
      env: {
        agentRuntime: "pi",
        deploymentModelConfigured: false,
        webOrigin: "https://koala.example.test",
        koalaJohnnyEnabled: true,
        koalaJohnnyReviewerUserId: johnny.userId,
      },
    } as unknown as RouterDeps;
  });
  afterEach(async () => {
    if (!owner) return;
    await system.messagingIdentity.deleteMany({
      where: { userId: { in: [owner.userId, other.userId] } },
    });
    await system.organization.deleteMany({ where: { id: { in: [owner.spaceId, other.spaceId] } } });
    await system.user.deleteMany({
      where: { id: { in: [owner.userId, other.userId, ...people.splice(0)] } },
    });
  });
  afterAll(async () => {
    await close?.();
  });

  const call = async (actor: Actor, path: string, input?: Record<string, unknown>) => {
    const handler = new RPCHandler(createRouter(deps));
    const { response } = await handler.handle(
      new Request(`http://127.0.0.1/rpc/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: input ?? {} }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    const body = (await response!.json().catch(() => ({}))) as { json?: unknown };
    return { status: response!.status, body: body.json as Record<string, unknown> };
  };

  /** The owner's private chat with the agent, with one turn that failed after a refusal. */
  const privateChatWithFailedTurn = async () => {
    const { threadId } = await createKoalaChatsService(prisma).create(owner, {
      botId,
      clientNonce: randomUUID(),
    });
    const request = await runAsTenant(owner, () =>
      prisma.message.create({
        data: {
          threadId,
          role: "user",
          authorUserId: owner.userId,
          seq: 1,
          blocks: [{ kind: "text", text: "Manda la fattura inventata al cliente di prova." }],
        },
      }),
    );
    const task = await system.task.create({
      data: {
        spaceId: owner.spaceId,
        botId,
        threadId,
        userId: owner.userId,
        prompt: "prova",
        status: "failed",
      },
    });
    // The database's clock, as the switch's stamp: the Mac's and the container's may differ.
    const [clock] = await system.$queryRaw<Array<{ at: Date }>>`SELECT clock_timestamp() AS at`;
    const run = await system.run.create({
      data: {
        spaceId: owner.spaceId,
        botId,
        threadId,
        taskId: task.id,
        userId: owner.userId,
        status: "failed",
        trigger: "user",
        error: "Errore inventato del turno",
        sourceMessageId: request.id,
        completedAt: clock!.at,
      },
    });
    await system.message.create({
      data: {
        threadId,
        role: "bot",
        botId,
        seq: 2,
        runId: run.id,
        blocks: [{ kind: "text", text: "Non riesco a inviare l'email: è bloccata." }],
      },
    });
    const event = (seq: number, type: string, payload: Record<string, string>) =>
      system.event.create({
        data: { spaceId: owner.spaceId, threadId, botId, seq, type, payload, runId: run.id },
      });
    await event(9001, "agent.tool.called", { name: "send_email", executionId: "call-1" });
    await event(9002, "agent.tool.completed", {
      name: "send_email",
      executionId: "call-1",
      outcome: "error",
      error: "send_email is blocked in this space",
      refusal: "approval_denied",
    });
    return { threadId, runId: run.id };
  };

  const chatReads = (threadId: string) =>
    system.securityEvent
      .findMany({
        where: { type: "koala.johnny.chat_read", userId: johnny.userId, spaceId: owner.spaceId },
        select: { metadata: true, createdAt: true },
      })
      .then((rows) =>
        rows.filter((row) => (row.metadata as { threadId?: string }).threadId === threadId),
      );

  it("answers 404 on every chat while the switch is off", async () => {
    const { threadId } = await privateChatWithFailedTurn();
    for (const chatId of [threadId, botId, otherThreadId]) {
      const read = await call(johnny, "koalaJohnny/readChat", { chatId });
      expect(read.status, chatId).toBe(404);
    }
    expect((await call(johnny, "koalaJohnny/reviewDay")).status).toBe(404);
    expect((await call(member, "koalaJohnnyReview/get")).body).toEqual({
      available: true,
      enabled: false,
      canManage: false,
      lastCheck: null,
      nextCheckAt: null,
    });
    expect(await chatReads(threadId)).toEqual([]);
  });

  it("lets only an administrator turn it on, and every member sees it on", async () => {
    const refused = await call(member, "koalaJohnnyReview/set", { enabled: true });
    expect(refused).toMatchObject({ status: 403 });
    const turned = await call(owner, "koalaJohnnyReview/set", { enabled: true });
    expect(turned.status).toBe(200);
    expect(turned.body).toMatchObject({ available: true, enabled: true, canManage: true });
    expect((await call(member, "koalaJohnnyReview/get")).body).toMatchObject({ enabled: true });
    // The change is in the security log, with who made it.
    const changes = await system.securityEvent.count({
      where: { type: "koala.johnny.review.enabled", userId: owner.userId, spaceId: owner.spaceId },
    });
    expect(changes).toBe(1);
    // Nobody moves the start of the review back: the database stamps it.
    await expect(
      runAsTenant(
        owner,
        () =>
          prisma.$executeRaw`UPDATE koala_johnny_review_settings
          SET "enabledAt" = now() - interval '30 days', "updatedByUserId" = ${owner.userId}
          WHERE "spaceId" = ${owner.spaceId}`,
      ),
    ).resolves.toBe(1);
    const [row] = await system.$queryRaw<Array<{ old: boolean }>>`
      SELECT "enabledAt" < now() - interval '1 day' AS old FROM koala_johnny_review_settings
      WHERE "spaceId" = ${owner.spaceId}`;
    expect(row?.old).toBe(false);
  });

  // 22/11/2026, prova dal vivo in «Prove tecniche»: «Prova Collaudo» is a company administrator
  // but a guest of the organization. The app showed her the switch as hers to change, and the
  // database, which never lets a guest change it, refused the row: an internal server error.
  it("tells an administrator who is a guest that the switch is not theirs, without a server error", async () => {
    const guest = await person(owner.spaceId, "Amministratrice Ospite", "admin");
    await system.member.updateMany({
      where: { organizationId: owner.spaceId, userId: guest.userId },
      data: { role: "guest" },
    });
    // She sees the switch, and that she cannot change it.
    expect((await call(guest, "koalaJohnnyReview/get")).body).toMatchObject({
      available: true,
      enabled: false,
      canManage: false,
    });
    for (const enabled of [true, false])
      expect(await call(guest, "koalaJohnnyReview/set", { enabled })).toMatchObject({
        status: 403,
      });
    // Nothing was written, and nothing changed for who may: the owner still turns it on.
    expect((await call(owner, "koalaJohnnyReview/get")).body).toMatchObject({
      enabled: false,
      canManage: true,
    });
    expect((await call(owner, "koalaJohnnyReview/set", { enabled: true })).status).toBe(200);
    // With the switch on she still cannot turn it off, nor ask for a check from its button.
    expect((await call(guest, "koalaJohnnyReview/check")).status).toBe(403);
    expect(await call(guest, "koalaJohnnyReview/set", { enabled: false })).toMatchObject({
      status: 403,
    });
    expect((await call(guest, "koalaJohnnyReview/get")).body).toMatchObject({
      enabled: true,
      canManage: false,
    });
  });

  // 21/11/2026, prova dal vivo: with the contents encrypted the report showed «rkz1:…» as title.
  it("names a private chat by its readable title, or says it has none", async () => {
    const { threadId } = await privateChatWithFailedTurn();
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    const label = async () =>
      (
        (await call(johnny, "koalaJohnny/readChat", { chatId: threadId, last: 1 })).body as {
          chat: { label: string };
        }
      ).chat.label;
    expect(await label()).toMatch(/^chat privata senza titolo di .+ con .+$/);
    await createKoalaChatsService(prisma).rename(owner, {
      threadId,
      title: "Fatture inventate di novembre",
    });
    const [stored] = await system.$queryRaw<Array<{ title: string }>>`
      SELECT title FROM koala_chats WHERE "threadId" = ${threadId}`;
    // With CONTENT_ENCRYPTION=on the column holds the envelope, never the words.
    if (process.env.CONTENT_ENCRYPTION === "on") expect(stored?.title).toMatch(/^rkz1:/);
    const named = await label();
    expect(named).toMatch(/^chat privata «Fatture inventate di novembre» di .+ con .+$/);
    expect(named).not.toContain("rkz1:");
  });

  it("with the switch on, Johnny reads a private chat of his space, and the read is logged", async () => {
    const { threadId, runId } = await privateChatWithFailedTurn();
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    const read = await call(johnny, "koalaJohnny/readChat", { chatId: threadId, last: 10 });
    expect(read.status).toBe(200);
    const body = read.body as {
      chat: { threadId: string; kind: string; chatLink: string };
      messages: Array<{ who: string; text: string; steps: string[]; runError: string | null }>;
    };
    expect(body.chat).toMatchObject({ threadId, kind: "personal" });
    expect(body.chat.chatLink).toBe(
      `https://koala.example.test/app/${botId}?chat=${encodeURIComponent(threadId)}`,
    );
    expect(body.messages.map((message) => message.text)).toEqual([
      "Manda la fattura inventata al cliente di prova.",
      "Non riesco a inviare l'email: è bloccata.",
    ]);
    expect(body.messages[1]).toMatchObject({
      steps: ["send_email: rifiutato (approval_denied) — send_email is blocked in this space"],
      runError: "Errore inventato del turno",
    });
    const logged = await chatReads(threadId);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.metadata).toMatchObject({ reason: "full", count: 2, kind: "thread" });
    // Johnny got no right to the chat: as himself he still reads nothing of it.
    const own = await runAsTenant(johnny, () =>
      Promise.all([
        prisma.thread.count({ where: { id: threadId } }),
        prisma.message.count({ where: { threadId } }),
      ]),
    );
    expect(own).toEqual([0, 0]);
    expect(runId).toBeTruthy();
  });

  it("never reads a chat of another space, from his space or from the other one", async () => {
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    expect((await call(johnny, "koalaJohnny/readChat", { chatId: otherThreadId })).status).toBe(
      404,
    );
    const elsewhere = { ...johnny, spaceId: other.spaceId } as Actor;
    expect((await call(elsewhere, "koalaJohnny/readChat", { chatId: otherThreadId })).status).toBe(
      404,
    );
    expect((await call(elsewhere, "koalaJohnny/reviewDay")).status).toBe(404);
  });

  it("refuses the procedure to everyone but Johnny's account", async () => {
    const { threadId } = await privateChatWithFailedTurn();
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    for (const actor of [member, admin, owner]) {
      expect((await call(actor, "koalaJohnny/readChat", { chatId: threadId })).status).toBe(404);
      expect((await call(actor, "koalaJohnny/reviewDay")).status).toBe(404);
    }
    // An installation without Johnny's account named lets nobody read.
    deps = { ...deps, env: { ...deps.env, koalaJohnnyReviewerUserId: undefined } } as RouterDeps;
    expect((await call(johnny, "koalaJohnny/readChat", { chatId: threadId })).status).toBe(404);
  });

  it("reports a failed turn with a refusal once, as one turn of one chat", async () => {
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    const { threadId, runId } = await privateChatWithFailedTurn();
    const first = await call(johnny, "koalaJohnny/reviewDay");
    expect(first.status).toBe(200);
    const report = first.body as {
      checkId: string;
      chats: Array<{
        threadId: string;
        summary: string;
        turns: Array<{ runId: string; signals: string[] }>;
      }>;
      ids: string[];
      lines: string[];
    };
    expect(report.chats).toHaveLength(1);
    expect(report.chats[0]?.threadId).toBe(threadId);
    expect(report.chats[0]?.turns).toHaveLength(1);
    expect(report.chats[0]?.turns[0]).toMatchObject({ runId });
    expect(report.chats[0]?.turns[0]?.signals).toEqual(
      expect.arrayContaining(["turn_failed", "tool_refused", "agent_cannot"]),
    );
    expect(report.ids).toHaveLength(1);
    expect(report.lines.join("\n")).toContain(`?chat=${encodeURIComponent(threadId)}`);
    expect(report.lines.join("\n")).toContain("rifiuto 1 (send_email: approval_denied)");
    expect(report.lines.length).toBeLessThan(40);
    expect((await chatReads(threadId)).length).toBeGreaterThan(0);
    // Until the bridge confirms, the turn stays in the report; never as a second row.
    const again = await call(johnny, "koalaJohnny/reviewDay");
    expect((again.body as { ids: string[] }).ids).toEqual(report.ids);
    const confirmed = await call(johnny, "koalaJohnny/reviewDelivered", {
      ids: report.ids,
      checkId: (again.body as { checkId: string }).checkId,
    });
    expect(confirmed.body).toEqual({ ok: true, marked: 1 });
    expect((await call(member, "koalaJohnnyReview/get")).body).toMatchObject({
      lastCheck: { status: "done", source: "daily" },
    });
    // The next check reads from where the last one stopped, and finds nothing new.
    const later = await call(johnny, "koalaJohnny/reviewDay");
    expect((later.body as { chats: unknown[] }).chats).toEqual([]);
    expect(new Date((later.body as { from: string }).from).getTime()).toBeGreaterThan(
      Date.now() - 60_000,
    );
    const rows = await system.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM koala_johnny_reviews WHERE "spaceId" = ${owner.spaceId}`;
    expect(Number(rows[0]?.n)).toBe(1);
    // The report keeps no chat text in the database.
    const stored = await system.$queryRaw<Array<{ row: string }>>`
      SELECT row_to_json(r)::text AS row FROM koala_johnny_reviews r WHERE "spaceId" = ${owner.spaceId}`;
    expect(stored[0]?.row).not.toContain("fattura");
    // A person cannot read the review rows through a policy.
    const seen = await runAsTenant(
      owner,
      () => prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM koala_johnny_reviews`,
    );
    expect(seen).toEqual([]);
  });

  it("leaves out turns that ended before the switch turned on", async () => {
    await privateChatWithFailedTurn();
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    const report = await call(johnny, "koalaJohnny/reviewDay");
    expect(report.status).toBe(200);
    expect((report.body as { chats: unknown[] }).chats).toEqual([]);
  });

  /** The review events Johnny's bridge receives on the stream it follows for cases. */
  const streamed = async (actor: Actor, events: string[]) => {
    deps = {
      ...deps,
      koalaJohnnyEvents: {
        async *follow() {
          yield KOALA_JOHNNY_READY;
          for (const event of events) yield event;
        },
      },
    } as unknown as RouterDeps;
    const handler = new RPCHandler(createRouter(deps));
    const { response } = await handler.handle(
      new Request("http://127.0.0.1/rpc/koalaJohnny/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ json: {} }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    const text = await new Response(response!.body).text();
    return text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => JSON.parse(line.slice(5)) as { json?: { type?: string; review?: unknown } })
      .flatMap((data) => (data.json?.type === "review" ? [data.json.review] : []));
  };

  it("lets an administrator ask for a check now, once every 15 minutes, for the bridge", async () => {
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    expect((await call(member, "koalaJohnnyReview/check")).status).toBe(403);
    const asked = await call(owner, "koalaJohnnyReview/check");
    expect(asked.status).toBe(200);
    expect(asked.body).toMatchObject({ lastCheck: { status: "running", source: "button" } });
    expect(typeof (asked.body as { nextCheckAt?: string }).nextCheckAt).toBe("string");
    // Pressed again within 15 minutes: refused, with when it can be asked again, in Italian.
    const again = await call(admin, "koalaJohnnyReview/check");
    expect(again.status).toBe(429);
    expect(String((again.body as { message?: string }).message)).toMatch(
      /Puoi chiederlo di nuovo dalle \d{2}:\d{2}\./,
    );
    const checks = await system.$queryRaw<Array<{ id: string; source: string; status: string }>>`
      SELECT id, source, status FROM koala_johnny_review_checks WHERE "spaceId" = ${owner.spaceId}`;
    expect(checks).toHaveLength(1);
    const checkId = checks[0]!.id;
    // The bridge of Johnny's account gets the request; nobody else's stream does.
    expect(await streamed(johnny, [`review:${checkId}`])).toEqual([
      expect.objectContaining({ id: checkId, source: "button" }),
      expect.objectContaining({ id: checkId, source: "button" }),
    ]);
    expect(await streamed(admin, [`review:${checkId}`])).toEqual([]);
    // The bridge does the check it was given; then it is done.
    const report = await call(johnny, "koalaJohnny/reviewDay", { checkId });
    expect(report.status).toBe(200);
    expect((report.body as { checkId: string }).checkId).toBe(checkId);
    await call(johnny, "koalaJohnny/reviewDelivered", { ids: [], checkId });
    expect((await call(member, "koalaJohnnyReview/get")).body).toMatchObject({
      lastCheck: { status: "done", source: "button" },
    });
    // A finished check cannot be started again.
    expect((await call(johnny, "koalaJohnny/reviewDay", { checkId })).status).toBe(404);
  });

  it("takes «@Johnny controlla le chat» as the same request, without waking the agent", async () => {
    await call(owner, "koalaJohnnyReview/set", { enabled: true });
    const threadId = (await system.thread.findFirstOrThrow({ where: { primaryBotId: botId } })).id;
    const send = () =>
      call(owner, "threads/send", {
        botId,
        threadId,
        text: "@Johnny controlla le chat, per favore",
        clientNonce: randomUUID(),
      });
    const first = await send();
    expect(first).toMatchObject({ status: 200 });
    expect(first.body).toMatchObject({ personCallOnly: true });
    const second = await send();
    expect(second.status).toBe(200);
    const checks = await system.$queryRaw<Array<{ source: string; requestedByUserId: string }>>`
      SELECT source, "requestedByUserId" FROM koala_johnny_review_checks
      WHERE "spaceId" = ${owner.spaceId}`;
    expect(checks).toEqual([{ source: "mention", requestedByUserId: owner.userId }]);
    const notes = (
      await system.message.findMany({
        where: { threadId, role: "system" },
        select: { blocks: true },
        orderBy: { seq: "asc" },
      })
    ).map((message) => JSON.stringify(message.blocks));
    expect(notes.some((note) => note.includes("Johnny controlla le chat adesso"))).toBe(true);
    expect(notes.some((note) => note.includes("Puoi chiederlo di nuovo dalle"))).toBe(true);
    expect(await system.run.count({ where: { threadId } })).toBe(0);
    // A request to check is not a case for the direction.
    const cases = await system.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM koala_support_requests WHERE "spaceId" = ${owner.spaceId}`;
    expect(cases).toEqual([]);
  });
});
