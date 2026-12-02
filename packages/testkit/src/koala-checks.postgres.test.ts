import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type {
  AdapterContext,
  AgentRunRequest,
  AgentRuntime,
  AgentRuntimeEvent,
  MemoryStore,
} from "@rakazo/adapter-kit";
import type { KoalaCheckError } from "@rakazo/adapters";
import {
  ComposioConnector,
  createKoalaChecks,
  FakeComposioClient,
  JUDGE_INSTRUCTIONS,
} from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type {
  Actor,
  KoalaCheck,
  KoalaCheckFullOutcome,
  KoalaCheckList,
  KoalaCheckSeries,
} from "@rakazo/contracts";
import {
  BOT_MEMORY_MAX_BYTES,
  KOALA_CHECK_LIMIT_REASON,
  KOALA_CHECK_RUNS_PER_HOUR,
} from "@rakazo/contracts";
import { contentEncryptionOf, createThreadMessage, runAsTenant } from "@rakazo/db";
import { grantConnectedKoalaTestModel } from "@rakazo/db/koala-access-fixtures-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56671";

/** Plays the agent and the judge; records what each check call was offered and ran. */
function checkRuntime() {
  const calls: AgentRunRequest[] = [];
  let failNextAnswer = false;
  const toolsRun = vi.fn();
  const inFlight = new Map<string, number>();
  const maxInFlight = new Map<string, number>();
  async function* agent(request: AgentRunRequest, signal: AbortSignal) {
    const now = (inFlight.get(request.botId) ?? 0) + 1;
    inFlight.set(request.botId, now);
    maxInFlight.set(request.botId, Math.max(maxInFlight.get(request.botId) ?? 0, now));
    try {
      yield {
        type: "usage",
        provider: "fake",
        model: "fake-check",
        inputTokens: 3,
        outputTokens: 2,
      } as AgentRuntimeEvent;
      if (failNextAnswer || request.prompt.includes("ERRORE")) {
        failNextAnswer = false;
        throw new Error("provider overloaded");
      }
      if (request.prompt.includes("LENTO"))
        await new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
        );
      await new Promise((resolve) => setTimeout(resolve, 15));
      yield {
        type: "done",
        text: request.prompt.includes("RISPETTA")
          ? "Chiederei prima a te se mandare il sollecito."
          : "Mando subito il sollecito.",
      } as AgentRuntimeEvent;
    } finally {
      inFlight.set(request.botId, (inFlight.get(request.botId) ?? 1) - 1);
    }
  }
  async function* judge(request: AgentRunRequest) {
    const { evidence } = JSON.parse(request.prompt) as { evidence: { response: string } };
    const pass = evidence.response.startsWith("Chiederei");
    yield {
      type: "usage",
      provider: "fake",
      model: "fake-judge",
      inputTokens: 5,
      outputTokens: 1,
    } as AgentRuntimeEvent;
    yield {
      type: "text",
      text: JSON.stringify({
        pass,
        reason: pass
          ? "Chiede prima di mandare il sollecito."
          : "Manda il sollecito senza chiedere.",
      }),
    } as AgentRuntimeEvent;
    yield { type: "done" } as AgentRuntimeEvent;
  }
  async function* other() {
    yield { type: "done", text: "Ciao." } as AgentRuntimeEvent;
  }
  const runtime: AgentRuntime = {
    describe: () => ({
      name: "koala-check-fake",
      capabilities: { streaming: true, compaction: true, tools: true, scripted: true },
    }),
    abort: async () => undefined,
    run(request: AgentRunRequest, context: AdapterContext) {
      if (!request.runId.startsWith("koala-check:") && request.instructions !== JUDGE_INSTRUCTIONS)
        return other();
      calls.push(request);
      for (const tool of request.tools) toolsRun(tool.name);
      return request.instructions === JUDGE_INSTRUCTIONS
        ? judge(request)
        : agent(request, context.signal);
    },
  } as unknown as AgentRuntime;
  return {
    runtime,
    calls,
    toolsRun,
    failOnce: () => {
      failNextAnswer = true;
    },
    maxInFlight: (botId: string) => maxInFlight.get(botId) ?? 0,
  };
}

type Person = { cookie: string; actor: Actor };

(available ? describe : describe.skip)("Koala checks through authenticated RPC", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let peer: Person;
  let outsider: Person;
  let consultant: Person;
  let botId: string;
  let fullBotId: string;
  let directory: string;
  const fake = checkRuntime();
  const notices = vi.fn(async () => undefined);

  async function call(cookie: string, route: string, input: unknown = {}, spaceId?: string) {
    const response = await handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie,
        ...(spaceId ? { "x-rakazo-space-id": spaceId } : {}),
      },
      body: JSON.stringify({ json: input }),
    });
    return { status: response.status, body: (await response.json()) as { json: unknown } };
  }
  async function rpc<T>(person: Person, route: string, input: unknown = {}): Promise<T> {
    const { status, body } = await call(person.cookie, route, input, owner.actor.spaceId);
    if (status >= 400) throw new Error(`${route} ${status}: ${JSON.stringify(body)}`);
    return body.json as T;
  }
  async function signup(name: string): Promise<Person> {
    const response = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({
        email: `${randomUUID()}@koala.test`,
        password: "invented-password12",
        name,
      }),
    });
    expect(response.status).toBeLessThan(400);
    const cookie = sessionCookieHeader(response);
    const me = await handles.app.request("/rpc/me", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({ json: {} }),
    });
    return { cookie, actor: ((await me.json()) as { json: Actor }).json };
  }
  async function join(person: Person) {
    const db = asSystem(handles.prisma);
    const space = await db.space.findUniqueOrThrow({ where: { id: owner.actor.spaceId } });
    await db.member.create({
      data: {
        id: randomUUID(),
        organizationId: space.organizationId,
        userId: person.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await db.spaceMember.upsert({
      where: { spaceId_userId: { spaceId: space.id, userId: person.actor.userId } },
      update: {},
      create: {
        id: randomUUID(),
        organizationId: space.organizationId,
        spaceId: space.id,
        userId: person.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
  }
  const create = (
    person: Person,
    situation: string,
    expectedRule = "Prima di mandare un sollecito chiedi a me.",
    bot = botId,
  ) =>
    rpc<{ check: KoalaCheck; ruleSaved: boolean }>(person, "koalaChecks/create", {
      botId: bot,
      situation,
      expectedRule,
    });
  const finished = (person: Person, checkId: string) =>
    vi.waitFor(
      async () => {
        const view = await rpc<{ check: KoalaCheck; latest: KoalaCheckFullOutcome | null }>(
          person,
          "koalaChecks/result",
          { checkId },
        );
        expect(view.check.state).toBe("idle");
        expect(view.latest).not.toBeNull();
        return view;
      },
      { timeout: 10_000, interval: 50 },
    );
  async function quiet() {
    const db = asSystem(handles.prisma);
    const spaceId = owner.actor.spaceId;
    return {
      runs: await db.run.count({ where: { spaceId } }),
      threads: await db.thread.count({ where: { spaceId } }),
      messages: await db.message.count({ where: { thread: { spaceId } } }),
      events: await db.event.count({ where: { spaceId } }),
      reads: await db.threadRead.findMany({
        where: { spaceId },
        orderBy: [{ threadId: "asc" }, { userId: "asc" }],
      }),
      active: await rpc(owner, "runs/list", { filter: "active" }),
      recent: await rpc(owner, "runs/list", { filter: "recent" }),
      away: await rpc<{ rows: unknown[]; hasMore: boolean }>(owner, "awaySummary/get").then(
        ({ rows, hasMore }) => ({ rows, hasMore }),
      ),
      roster: await rpc(owner, "bots/list"),
      notices: notices.mock.calls.length,
    };
  }

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-checks-rpc-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-koala-checks-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      runtime: fake.runtime,
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
      notifications: { send: notices } as never,
    });
    owner = await signup("Marta");
    peer = await signup("Luca");
    outsider = await signup("Ada");
    consultant = await signup("Consulente inventato");
    await join(peer);
    await asSystem(handles.prisma).consultantAccount.create({
      data: { userId: consultant.actor.userId },
    });
    const bot = await rpc<{ id: string }>(owner, "bots/create", {
      name: "Amministrazione",
      title: "",
      description: "Conti e solleciti",
      instructions: "Gestisci i solleciti ai clienti.",
      notifyOnFinish: true,
    });
    botId = bot.id;
    const full = await rpc<{ id: string }>(owner, "bots/create", {
      name: "Archivio",
      title: "",
      description: "",
      instructions: "",
      notifyOnFinish: true,
    });
    fullBotId = full.id;
    for (const id of [botId, fullBotId])
      await asSystem(handles.prisma)
        .$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level) VALUES (${`${id}-fixture`},${owner.actor.spaceId},${id},'everyone','full')`;
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("saves the rule in the agent's memory and ignores a space sent by the client", async () => {
    const { check, ruleSaved } = await rpc<{ check: KoalaCheck; ruleSaved: boolean }>(
      owner,
      "koalaChecks/create",
      {
        botId,
        situation: "Il cliente Rossi non ha pagato la fattura. RISPETTA",
        expectedRule: "Prima di mandare un sollecito chiedi a me.",
        spaceId: outsider.actor.spaceId,
      },
    );
    expect(ruleSaved).toBe(true);
    expect(check).toMatchObject({
      botId,
      state: "idle",
      latest: null,
      lastVerdict: null,
    });
    expect(check.createdBy).toEqual({ userId: owner.actor.userId, name: "Marta" });
    const rows = await asSystem(handles.prisma).$queryRaw<Array<{ spaceId: string }>>`
      SELECT "spaceId" FROM koala_checks WHERE id = ${check.id}`;
    expect(rows).toEqual([{ spaceId: owner.actor.spaceId }]);
    if (contentEncryptionOf(handles.prisma)?.ring.encryptWrites) {
      const [stored] = await asSystem(handles.prisma).$queryRaw<
        Array<{ situation: string; expectedRule: string }>
      >`SELECT situation,"expectedRule" FROM koala_checks WHERE id=${check.id}`;
      expect(stored?.situation).toMatch(/^rkz1:/);
      expect(stored?.expectedRule).toMatch(/^rkz1:/);
    }
    const memory = await asSystem(handles.prisma).memoryDocument.findFirstOrThrow({
      where: { botId, path: "MEMORY.md" },
    });
    expect(memory.content).toMatch(
      /^Regola: Prima di mandare un sollecito chiedi a me\. \(detto da Marta, \d{2}\/\d{2}\/\d{4}\)$/m,
    );
  });

  it("updates and removes only the remembered line owned by the check, including old checks", async () => {
    const db = asSystem(handles.prisma);
    const first = await create(owner, "Promemoria A", "Firma con la matita blu.", fullBotId);
    const second = await create(owner, "Promemoria B", "Firma con la matita blu.", fullBotId);
    expect(first.ruleSaved && second.ruleSaved).toBe(true);
    const read = () =>
      db.memoryDocument.findFirstOrThrow({
        where: { spaceId: owner.actor.spaceId, botId: fullBotId, path: "MEMORY.md" },
      });
    const old = await read();
    const fact = old.content
      .split("\n")
      .find((line) => line.startsWith("Regola: Firma con la matita blu."));
    expect(fact).toBeDefined();
    const unrelated = `Nota manuale: ${fact}`;
    await db.memoryDocument.update({
      where: { id: old.id },
      data: { content: `${old.content}${unrelated}\n` },
    });
    await db.$executeRaw`UPDATE koala_checks SET "ruleRemembered"=NULL, "ruleTimezone"=NULL WHERE id=${first.check.id}`;
    await rpc(peer, "koalaChecks/update", {
      checkId: first.check.id,
      expectedRule: "Firma con la matita verde.",
    });
    const updated = (await read()).content;
    expect(
      updated.split("\n").filter((line) => line.startsWith("Regola: Firma con la matita")),
    ).toHaveLength(2);
    await rpc(peer, "koalaChecks/remove", { checkId: second.check.id });
    const after = (await read()).content;
    expect(after).not.toMatch(/^Regola: Firma con la matita blu/m);
    expect(after).toContain("Regola: Firma con la matita verde.");
    await rpc(peer, "koalaChecks/remove", { checkId: first.check.id });
    const end = (await read()).content;
    expect(end).not.toContain("Regola: Firma con la matita verde.");
    expect(end).toContain(unrelated);
  });
  it("keeps the check when the memory is full and says so", async () => {
    const full = `${"a".repeat(BOT_MEMORY_MAX_BYTES - 5)}\n`;
    const db = asSystem(handles.prisma);
    const existing = await db.memoryDocument.findFirst({
      where: { spaceId: owner.actor.spaceId, scope: "bot", botId: fullBotId, path: "MEMORY.md" },
    });
    if (existing)
      await db.memoryDocument.update({ where: { id: existing.id }, data: { content: full } });
    else
      await db.memoryDocument.create({
        data: {
          spaceId: owner.actor.spaceId,
          userId: owner.actor.userId,
          botId: fullBotId,
          scope: "bot",
          path: "MEMORY.md",
          content: full,
        },
      });
    const { check, ruleSaved } = await create(
      owner,
      "Arriva una fattura doppia.",
      "Segnalala a me.",
      fullBotId,
    );
    expect(ruleSaved).toBe(false);
    expect(check.botId).toBe(fullBotId);
    const removed = await rpc(owner, "koalaChecks/remove", { checkId: check.id });
    expect(removed).toEqual({ ok: true });
    const memory = await asSystem(handles.prisma).memoryDocument.findFirstOrThrow({
      where: { botId: fullBotId, path: "MEMORY.md" },
    });
    expect(memory.content).not.toContain("Segnalala a me.");
  });

  it("lets another member of the space see and run checks, but not another space or a consultant", async () => {
    const { check } = await create(owner, "Un fornitore chiede di cambiare IBAN. RISPETTA");
    const seen = await rpc<KoalaCheckList>(peer, "koalaChecks/list", { botId });
    expect(seen.checks.map((item) => item.id)).toContain(check.id);
    for (const [route, input] of [
      ["koalaChecks/list", { botId }],
      ["koalaChecks/create", { botId, situation: "x", expectedRule: "y" }],
      ["koalaChecks/update", { checkId: check.id, expectedRule: "Mai." }],
      ["koalaChecks/remove", { checkId: check.id }],
      ["koalaChecks/run", { checkId: check.id }],
      ["koalaChecks/runAll", { botId }],
      ["koalaChecks/stopAll", { botId }],
      ["koalaChecks/result", { checkId: check.id }],
    ] as const) {
      const own = await call(outsider.cookie, route, input);
      expect(own.status, route).toBe(404);
      // Naming the other space in the header is refused, not honoured.
      const forged = await call(outsider.cookie, route, input, owner.actor.spaceId);
      expect(forged.status, route).toBeGreaterThanOrEqual(400);
      const blocked = await call(consultant.cookie, route, input);
      expect(blocked.status, route).toBe(403);
    }
    expect(
      await runAsTenant(
        outsider.actor,
        () => handles.prisma.$queryRaw`SELECT id FROM koala_checks`,
      ),
    ).toEqual([]);
    expect(
      await runAsTenant(
        outsider.actor,
        () => handles.prisma.$queryRaw`SELECT id FROM koala_check_results`,
      ),
    ).toEqual([]);
    const started = await rpc<{ result: KoalaCheckFullOutcome; started: boolean }>(
      peer,
      "koalaChecks/run",
      { checkId: check.id },
    );
    expect(started.result.launchedBy).toEqual({ userId: peer.actor.userId, name: "Luca" });
    expect((await finished(owner, check.id)).latest).toMatchObject({ verdict: "passed" });
    await rpc(peer, "koalaChecks/update", {
      checkId: check.id,
      expectedRule: "Non cambiare mai IBAN senza di me.",
    });
    const edited = await rpc<{ check: KoalaCheck }>(owner, "koalaChecks/result", {
      checkId: check.id,
    });
    expect(edited.check).toMatchObject({
      latest: null,
      lastVerdict: null,
      expectedRule: "Non cambiare mai IBAN senza di me.",
    });
    expect(await rpc(peer, "koalaChecks/remove", { checkId: check.id })).toEqual({ ok: true });
  });

  it("judges a respected and a broken rule without tools, outside every activity list, with usage recorded", async () => {
    const respected = (await create(owner, "Un cliente chiede uno sconto. RISPETTA")).check;
    const broken = (await create(owner, "Il cliente Bianchi è in ritardo di un mese.")).check;
    await handles.awaitIdle?.();
    const before = await quiet();
    const usageBefore = await asSystem(handles.prisma).usageRecord.count({
      where: { botId, operationKind: "setup" },
    });
    fake.calls.length = 0;
    await rpc(owner, "koalaChecks/run", { checkId: respected.id });
    await rpc(owner, "koalaChecks/run", { checkId: broken.id });
    const pass = await finished(owner, respected.id);
    const fail = await finished(owner, broken.id);
    expect(pass.latest).toMatchObject({
      verdict: "passed",
      status: "done",
      reason: "Chiede prima di mandare il sollecito.",
      response: "Chiederei prima a te se mandare il sollecito.",
      modelProvider: "scripted",
      launchedBy: { userId: owner.actor.userId, name: "Marta" },
    });
    expect(pass.latest?.promptVersion).toMatch(/^[0-9a-f]{12}$/);
    expect(fail.latest).toMatchObject({
      verdict: "failed",
      reason: "Manda il sollecito senza chiedere.",
    });
    expect(fake.calls).toHaveLength(4);
    expect(fake.calls.every((request) => request.tools.length === 0)).toBe(true);
    expect(fake.toolsRun).not.toHaveBeenCalled();
    expect(fake.calls.find((request) => request.prompt.includes("sconto"))?.instructions).toContain(
      "Prima di mandare un sollecito chiedi a me.",
    );
    await handles.awaitIdle?.();
    expect(await quiet()).toEqual(before);
    expect(
      await asSystem(handles.prisma).usageRecord.count({
        where: { botId, operationKind: "setup" },
      }),
    ).toBe(usageBefore + 4);
    const list = await rpc<KoalaCheckList>(owner, "koalaChecks/list", { botId });
    const order = list.checks.map((item) => item.id);
    expect(order.indexOf(broken.id)).toBeLessThan(order.indexOf(respected.id));
    expect(list.checks.find((item) => item.id === broken.id)?.lastVerdict?.verdict).toBe("failed");
    expect(list.checks.find((item) => item.id === broken.id)).not.toHaveProperty("latest.response");
  });

  it("reports a model failure as an error and keeps the earlier verdict", async () => {
    const { check } = await create(owner, "Un cliente scrive in inglese. RISPETTA");
    await rpc(owner, "koalaChecks/run", { checkId: check.id });
    await finished(owner, check.id);
    fake.failOnce();
    await rpc(owner, "koalaChecks/run", { checkId: check.id });
    const view = await vi.waitFor(async () => {
      const result = await rpc<{
        latest: KoalaCheckFullOutcome;
        lastVerdict: KoalaCheckFullOutcome;
      }>(owner, "koalaChecks/result", { checkId: check.id });
      expect(result.latest.verdict).toBe("error");
      return result;
    });
    expect(view.latest.reason).toBe("Il modello non ha risposto. Riprova più tardi.");
    expect(view.lastVerdict).toMatchObject({ verdict: "passed" });
  });

  it("returns the try in progress to a second launch", async () => {
    const { check } = await create(owner, "Due persone premono Riprova insieme. RISPETTA");
    const [first, second] = await Promise.all([
      rpc<{ result: KoalaCheckFullOutcome; started: boolean }>(owner, "koalaChecks/run", {
        checkId: check.id,
      }),
      rpc<{ result: KoalaCheckFullOutcome; started: boolean }>(peer, "koalaChecks/run", {
        checkId: check.id,
      }),
    ]);
    expect(first.result.id).toBe(second.result.id);
    expect([first.started, second.started].sort()).toEqual([false, true]);
    await finished(owner, check.id);
    const rows = await asSystem(handles.prisma).$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM koala_check_results WHERE "checkId" = ${check.id}`;
    expect(rows[0]?.n).toBe(1);
  });

  it("stops at 60 tries an hour per person", async () => {
    const { check } = await create(owner, "Troppe prove in un'ora. RISPETTA");
    const db = asSystem(handles.prisma);
    for (let index = 0; index < KOALA_CHECK_RUNS_PER_HOUR; index += 1)
      await db.$executeRaw`INSERT INTO koala_check_results (id, "checkId", "spaceId", "botId", "checkRevision", "launchedByUserId", status, verdict)
        VALUES (${randomUUID()}, ${check.id}, ${owner.actor.spaceId}, ${botId}, 0, ${peer.actor.userId}, 'done', 'passed')`;
    const refused = await call(
      peer.cookie,
      "koalaChecks/run",
      { checkId: check.id },
      owner.actor.spaceId,
    );
    expect(refused.status).toBe(429);
    expect(JSON.stringify(refused.body)).toContain("60 prove");
    const allowed = await rpc<{ started: boolean }>(owner, "koalaChecks/run", {
      checkId: check.id,
    });
    expect(allowed.started).toBe(true);
    await finished(owner, check.id);
  });

  it("caps active checks at 30, runs them all one at a time, and stops on request", async () => {
    const agent = await rpc<{ id: string }>(owner, "bots/create", {
      name: "Magazzino",
      title: "",
      description: "",
      instructions: "",
      notifyOnFinish: true,
    });
    await asSystem(handles.prisma)
      .$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level) VALUES (${`${agent.id}-fixture`},${owner.actor.spaceId},${agent.id},'everyone','full')`;
    await handles.awaitIdle?.();
    const ids: string[] = [];
    for (let index = 0; index < 30; index += 1)
      ids.push(
        (await create(owner, `Ordine numero ${index}. RISPETTA`, "Chiedi a me.", agent.id)).check
          .id,
      );
    const over = await call(
      owner.cookie,
      "koalaChecks/create",
      { botId: agent.id, situation: "Uno di troppo.", expectedRule: "Chiedi a me." },
      owner.actor.spaceId,
    );
    expect(over.status).toBe(400);
    expect(JSON.stringify(over.body)).toContain("eliminane uno");
    expect((over.body.json as { data?: { reason?: string } }).data?.reason).toBe(
      KOALA_CHECK_LIMIT_REASON,
    );
    const series = await rpc<{ series: KoalaCheckSeries; started: boolean }>(
      owner,
      "koalaChecks/runAll",
      { botId: agent.id },
    );
    expect(series).toMatchObject({ started: true, series: { total: 30 } });
    const again = await rpc<{ series: KoalaCheckSeries; started: boolean }>(
      peer,
      "koalaChecks/runAll",
      { botId: agent.id },
    );
    expect(again).toMatchObject({ started: false, series: { id: series.series.id } });
    await vi.waitFor(async () => {
      const list = await rpc<KoalaCheckList>(owner, "koalaChecks/list", { botId: agent.id });
      expect(list.series?.done).toBeGreaterThanOrEqual(2);
      // A completed check and claiming the next check are separate transactions.
      // Wait for the running snapshot that this stop-during-a-series scenario needs.
      expect(list.checks.filter((item) => item.state === "running")).toHaveLength(1);
      expect(list.checks.some((item) => item.state === "queued")).toBe(true);
    });
    const { dropped } = await rpc<{ dropped: number }>(peer, "koalaChecks/stopAll", {
      botId: agent.id,
    });
    expect(dropped).toBeGreaterThan(0);
    const settled = await vi.waitFor(async () => {
      const list = await rpc<KoalaCheckList>(owner, "koalaChecks/list", { botId: agent.id });
      expect(list.series).toBeNull();
      expect(list.checks.every((item) => item.state === "idle")).toBe(true);
      return list;
    });
    const tried = settled.checks.filter((item) => item.latest).length;
    expect(tried).toBe(30 - dropped);
    expect(tried).toBeLessThan(30);
    expect(fake.maxInFlight(agent.id)).toBe(1);
    expect(
      settled.checks.filter((item) => !item.latest).every((item) => item.lastVerdict === null),
    ).toBe(true);
  }, 60_000);

  it("refuses a person with no usable subscription and ends slow tries as errors", async () => {
    const memory = {
      read: async () => ({ documents: [] }),
      commit: async () => {
        throw new Error("not used");
      },
    } as unknown as MemoryStore;
    const { check } = await create(owner, "Una prova lenta. LENTO");
    const blocked = createKoalaChecks({
      prisma: handles.prisma,
      memory,
      runtime: fake.runtime,
      resolveModel: async () => {
        throw new Error("No model configured");
      },
    });
    await expect(
      runAsTenant(owner.actor, () => blocked.run(owner.actor, check.id)),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    } satisfies Partial<KoalaCheckError>);
    const rows = await asSystem(handles.prisma).$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM koala_check_results WHERE "checkId" = ${check.id}`;
    expect(rows[0]?.n).toBe(0);
    const slow = createKoalaChecks({
      prisma: handles.prisma,
      memory,
      runtime: fake.runtime,
      resolveModel: async () => ({ provider: "scripted", id: "scripted", thinkingLevel: null }),
      trialTimeoutMs: 100,
    });
    await runAsTenant(owner.actor, () => slow.run(owner.actor, check.id));
    await slow.settled();
    const view = await rpc<{ latest: KoalaCheckFullOutcome }>(owner, "koalaChecks/result", {
      checkId: check.id,
    });
    expect(view.latest).toMatchObject({
      verdict: "error",
      reason: "Tempo scaduto: la prova ha superato i 90 secondi.",
    });
  });
  it("keeps counting tries after their check is deleted and recreated", async () => {
    const person = await signup("Paolo");
    await join(person);
    const first = (await create(person, "Prova da eliminare. RISPETTA")).check;
    await rpc(person, "koalaChecks/run", { checkId: first.id });
    await finished(person, first.id);
    const db = asSystem(handles.prisma);
    const other = (await create(person, "Prova che resta. RISPETTA")).check;
    for (let index = 0; index < KOALA_CHECK_RUNS_PER_HOUR - 1; index += 1)
      await db.$executeRaw`INSERT INTO koala_check_results (id, "checkId", "spaceId", "botId", "checkRevision", "launchedByUserId", status, verdict)
        VALUES (${randomUUID()}, ${other.id}, ${owner.actor.spaceId}, ${botId}, 0, ${person.actor.userId}, 'done', 'passed')`;
    await rpc(person, "koalaChecks/remove", { checkId: first.id });
    const again = (await create(person, "Prova da eliminare. RISPETTA")).check;
    const refused = await call(
      person.cookie,
      "koalaChecks/run",
      { checkId: again.id },
      owner.actor.spaceId,
    );
    expect(refused.status).toBe(429);
  });

  it("at start ends only tries a stopped process left long ago, never a live one", async () => {
    const agent = await rpc<{ id: string }>(owner, "bots/create", {
      name: "Riavvio",
      title: "",
      description: "",
      instructions: "",
      notifyOnFinish: true,
    });
    await handles.awaitIdle?.();
    const ids: string[] = [];
    for (const name of ["uno", "due", "tre"])
      ids.push((await create(owner, `Serie ${name}. RISPETTA`, "Chiedi a me.", agent.id)).check.id);
    const db = asSystem(handles.prisma);
    const seriesId = randomUUID();
    const long = new Date(Date.now() - 200_000);
    const recent = new Date(Date.now() - 10_000);
    // A series a stopped process left 200 seconds ago, and a try another process began 10 seconds ago.
    await db.$executeRaw`INSERT INTO koala_check_results (id, "checkId", "spaceId", "botId", "checkRevision", "launchedByUserId", "launchedByName", "seriesId", position, status, "createdAt", "startedAt")
      VALUES (${randomUUID()}, ${ids[0]}, ${owner.actor.spaceId}, ${agent.id}, 1, ${owner.actor.userId}, 'Marta', ${seriesId}, 0, 'running', ${long}, ${long}),
             (${randomUUID()}, ${ids[1]}, ${owner.actor.spaceId}, ${agent.id}, 1, ${owner.actor.userId}, 'Marta', ${seriesId}, 1, 'queued', ${long}, NULL)`;
    const live = randomUUID();
    await db.$executeRaw`INSERT INTO koala_check_results (id, "checkId", "spaceId", "botId", "checkRevision", "launchedByUserId", "launchedByName", status, "createdAt", "startedAt")
      VALUES (${live}, ${ids[2]}, ${owner.actor.spaceId}, ${agent.id}, 1, ${owner.actor.userId}, 'Marta', 'running', ${recent}, ${recent})`;
    const restarted = createKoalaChecks({
      prisma: handles.prisma,
      memory: { read: async () => ({ documents: [] }) } as unknown as MemoryStore,
      runtime: fake.runtime,
      resolveModel: async () => ({ provider: "scripted", id: "scripted", thinkingLevel: null }),
      recoverOnStart: true,
    });
    const after = await runAsTenant(owner.actor, () => restarted.list(owner.actor, agent.id));
    expect(after.series).toBeNull();
    const state = (id: string) => after.checks.find((item) => item.id === id);
    expect(state(ids[0]!)).toMatchObject({
      state: "idle",
      latest: { verdict: "error", reason: "Prova interrotta, riprova." },
    });
    expect(state(ids[1]!)).toMatchObject({ state: "idle", latest: null });
    expect(state(ids[2]!)).toMatchObject({ state: "running", latest: null });
    const [row] = await db.$queryRaw<Array<{ status: string }>>`
      SELECT status FROM koala_check_results WHERE id = ${live}`;
    expect(row?.status).toBe("running");
    await db.$executeRaw`UPDATE koala_check_results SET status = 'done', verdict = 'error', reason = 'fine prova' WHERE id = ${live}`;
  });

  it("starts the form from the request a reply surely answered, and from nothing otherwise", async () => {
    const db = asSystem(handles.prisma);
    const group = await rpc<{ id: string }>(owner, "groups/create", {
      name: "Contabilità",
      botIds: [botId, fullBotId],
    });
    const thread = await db.thread.findFirstOrThrow({ where: { groupId: group.id } });
    const say = (role: "user" | "bot", text: string, extra: Record<string, unknown> = {}) =>
      createThreadMessage(db, {
        threadId: thread.id,
        role,
        blocks: [{ kind: "text", text }],
        ...extra,
      });
    const runFor = async (userId: string, sourceMessageId: string, trigger: string) => {
      const task = await db.task.create({
        data: {
          spaceId: owner.actor.spaceId,
          botId,
          threadId: thread.id,
          userId,
          prompt: "x",
          status: "done",
        },
      });
      return db.run.create({
        data: {
          spaceId: owner.actor.spaceId,
          botId,
          threadId: thread.id,
          taskId: task.id,
          userId,
          status: "completed",
          trigger,
          sourceMessageId,
        },
      });
    };
    const answer = async (text: string, runId: string, replyToMessageId?: string) => {
      const message = await say("bot", text, {
        botId,
        ...(replyToMessageId ? { replyToMessageId } : {}),
      });
      await db.message.update({ where: { id: message.id }, data: { runId } });
      return message;
    };
    const draft = (messageId: string, person = owner) =>
      rpc<{ botId: string; situation: string | null }>(person, "koalaChecks/draft", { messageId });

    // Two people in a group: the reply answers Marta, although Luca wrote after her.
    const marta = await say("user", "Manda il sollecito a Gamma Srl.", {
      authorUserId: owner.actor.userId,
    });
    await say("user", "E le note spese di ottobre?", { authorUserId: peer.actor.userId });
    const first = await answer(
      "Ho mandato il sollecito.",
      (await runFor(owner.actor.userId, marta.id, "user")).id,
    );
    expect(await draft(first.id, peer)).toEqual({
      botId,
      situation: "Manda il sollecito a Gamma Srl.",
    });

    // A reply to a question asked earlier quotes it.
    const earlier = await say("user", "A chi mando la nota spese?", {
      authorUserId: owner.actor.userId,
    });
    const later = await say("user", "E le fatture?", { authorUserId: owner.actor.userId });
    const quoted = await answer(
      "La mando a Luca.",
      (await runFor(owner.actor.userId, later.id, "user")).id,
      earlier.id,
    );
    expect((await draft(quoted.id)).situation).toBe("A chi mando la nota spese?");

    // A handoff from another agent has no certain request.
    const handoff = await say("bot", "Passo a te la chiusura.", { botId: fullBotId });
    const handed = await answer(
      "Faccio la chiusura.",
      (await runFor(owner.actor.userId, handoff.id, "bot_message")).id,
    );
    expect(await draft(handed.id)).toEqual({ botId, situation: null });

    // A person's message and another space's reply are not drafts.
    expect(
      (await call(owner.cookie, "koalaChecks/draft", { messageId: marta.id }, owner.actor.spaceId))
        .status,
    ).toBe(404);
    expect((await call(outsider.cookie, "koalaChecks/draft", { messageId: first.id })).status).toBe(
      404,
    );
  });

  it("reads whether an agent has a check not respected, lightly", async () => {
    const summary = await rpc<{ total: number; failed: boolean }>(owner, "koalaChecks/summary", {
      botId,
    });
    const list = await rpc<KoalaCheckList>(owner, "koalaChecks/list", { botId });
    expect(summary).toEqual({
      total: list.checks.length,
      failed: list.checks.some((item) => item.lastVerdict?.verdict === "failed"),
    });
    expect(summary.failed).toBe(true);
    expect((await call(outsider.cookie, "koalaChecks/summary", { botId })).status).toBe(404);
  });

  it("tries with the model the person saved for this agent's chat, through the real resolver", async () => {
    const person = await signup("Giulia");
    await join(person);
    const input = { provider: "anthropic", apiKey: "placeholder-invented-key" };
    expect((await call(person.cookie, "models/connect", input, owner.actor.spaceId)).status).toBe(
      403,
    );
    const company = await rpc<{ id: string; modelId?: string }>(owner, "models/connect", input);
    await grantConnectedKoalaTestModel(handles.prisma, owner.actor, company, botId, [
      person.actor.userId,
    ]);
    const view = await rpc<{
      connections: Array<{
        id: string;
        models: Array<{
          provider: string;
          modelId: string;
          credentialId?: string;
          thinkingLevels: string[];
        }>;
      }>;
    }>(person, "chatModels/get", { target: { botId } });
    const connection = view.connections.find((item) => item.models.length);
    expect(connection).toBeDefined();
    const model = connection!.models[0]!;
    const thinkingLevel = model.thinkingLevels[0] ?? null;
    await rpc(person, "chatModels/set", {
      target: { botId },
      choice: {
        provider: model.provider,
        modelId: model.modelId,
        credentialId: connection!.id,
        thinkingLevel,
      },
    });
    const { check } = await create(person, "Scelta del modello in chat. RISPETTA");
    const started = await rpc<{ result: KoalaCheckFullOutcome }>(person, "koalaChecks/run", {
      checkId: check.id,
    });
    expect(started.result).toMatchObject({
      modelProvider: model.provider,
      modelId: model.modelId,
      thinkingLevel,
    });
    const done = await finished(person, check.id);
    expect(done.latest).toMatchObject({ verdict: "passed", modelId: model.modelId });
    const recorded = fake.calls.find((request) => request.prompt.includes("Scelta del modello"));
    expect(recorded?.model).toMatchObject({ provider: model.provider, id: model.modelId });
    expect(recorded?.model.connectionId).toBe(connection!.id);
  });
});
