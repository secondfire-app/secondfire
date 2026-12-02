/**
 * Koala fork, accensione del computer (21/11/2026): a person who may use an agent turns its
 * computer on, resets it or starts teaching on it by hand, on PostgreSQL with the restricted
 * role. These manual operations hold the computer under a run that no chat owns (`boot:<uuid>`,
 * `reset:<uuid>`, `teach:<uuid>`), which the chat barrier on `computer_execution_leases` used to
 * refuse with an internal error. A person of another space, or one who cannot see the agent,
 * still gets 404, exactly as for an agent that never existed, and nothing of theirs changes.
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EncryptedSecretStore } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import { ACTIVE_RUN_STATUSES } from "@rakazo/core";
import { asSystem, koalaComputerForWork } from "@rakazo/db";
import { seedKoalaCompanyModel } from "@rakazo/db/koala-access-fixtures-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
type Person = { cookie: string; userId: string; spaceId: string };
type Answer = { status: number; text: string };

suite("Koala: turning an agent's computer on by hand", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let system: typeof handles.prisma;
  const tag = randomUUID().replaceAll("-", "").slice(0, 12);
  const dir = mkdtempSync(join(tmpdir(), "koala-computer-boot-"));
  const origin = "http://127.0.0.1:55491";
  const people = {} as Record<"anna" | "bruno", Person>;
  /** Anna's agent shared with everyone in space A, her agent shared with nobody, Bruno's in B. */
  const bots = {} as Record<"shared" | "hidden" | "foreign", string>;
  let privateThreadId: string;
  let privateRunId: string;

  /** Calls are made inside space A (Anna's company, where Bruno is a plain member) unless named. */
  const call = async (
    who: Person,
    route: string,
    input: unknown,
    space = people.anna.spaceId,
  ): Promise<Answer> => {
    const response = await handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        origin,
        cookie: who.cookie,
        "content-type": "application/json",
        "x-rakazo-space-id": space,
      },
      body: JSON.stringify({ json: input ?? {} }),
    });
    return { status: response.status, text: await response.text() };
  };
  const rpc = async <T = Record<string, unknown>>(
    who: Person,
    route: string,
    input: unknown = {},
    space?: string,
  ): Promise<T> => {
    const answer = await call(who, route, input, space);
    if (answer.status !== 200) throw new Error(`${route} ${answer.status}: ${answer.text}`);
    return (JSON.parse(answer.text) as { json: T }).json;
  };
  const baseOf = async (botId: string) => {
    const bot = await system.bot.findUniqueOrThrow({
      where: { id: botId },
      include: { computer: { include: { executionLeases: true } } },
    });
    return bot.computer!;
  };
  const computerOf = async (botId: string, person = people.anna, runId?: string) => {
    const base = await baseOf(botId);
    const disk = await koalaComputerForWork(
      system,
      {
        spaceId: base.spaceId,
        userId: person.userId,
        botId,
        runId,
      },
      base,
    );
    return system.computer.findUniqueOrThrow({
      where: { id: disk.id },
      include: { executionLeases: true },
    });
  };
  /** Every lease of one agent, with its run and whether it still holds the computer. */
  const leasesOf = async (botId: string, person = people.anna) =>
    (await computerOf(botId, person)).executionLeases
      .filter((lease) => lease.botId === botId)
      .map((lease) => ({
        runId: lease.runId,
        fence: lease.fence,
        live: lease.expiresAt.getTime() > Date.now(),
      }));
  const snapshot = async (botId: string) => {
    const base = await baseOf(botId);
    return JSON.stringify(
      await system.computer.findMany({
        where: { OR: [{ id: base.id }, { koalaBaseId: base.id }] },
        select: {
          id: true,
          state: true,
          providerRef: true,
          updatedAt: true,
          executionLeases: true,
        },
        orderBy: { id: "asc" },
      }),
    );
  };
  /** The same answer whatever the agent's identifier, once that identifier is taken out. */
  const sameAnswer = (real: Answer, realId: string, ghost: Answer, ghostId: string) =>
    expect(real.text.replaceAll(realId, "ID")).toBe(ghost.text.replaceAll(ghostId, "ID"));

  beforeAll(async () => {
    process.env.BETTER_AUTH_URL = origin;
    process.env.WEB_ORIGIN = origin;
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-computer-boot-encryption",
      dataDir: dir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
    });
    system = asSystem(handles.prisma);
    for (const name of ["anna", "bruno"] as const) {
      const response = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          name: name === "anna" ? "Anna Inventata" : "Bruno Inventato",
          email: `${name}-boot-${tag}@example.test`,
          password: "invented-password12",
        }),
      });
      expect(response.status).toBe(200);
      const cookie = sessionCookieHeader(response);
      const me = await rpc<Person>({ cookie, userId: "", spaceId: "" }, "me", {}, "");
      people[name] = { cookie, userId: me.userId, spaceId: me.spaceId };
    }
    const { anna, bruno } = people;
    // Bruno owns space B and is a plain member of Anna's space A.
    const space = await system.space.findUniqueOrThrow({ where: { id: anna.spaceId } });
    await system.member.create({
      data: {
        id: `${tag}-bruno`,
        organizationId: space.organizationId,
        userId: bruno.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await system.spaceMember.upsert({
      where: { spaceId_userId: { spaceId: anna.spaceId, userId: bruno.userId } },
      create: {
        id: `${tag}-bruno-space`,
        spaceId: anna.spaceId,
        userId: bruno.userId,
        organizationId: space.organizationId,
        role: "member",
        createdAt: new Date(),
      },
      update: { role: "member" },
    });
    const bot = async (who: Person, name: string) =>
      (
        await rpc<{ id: string }>(
          who,
          "bots/create",
          {
            name,
            title: "",
            description: "Agente inventato",
            instructions: "Istruzioni inventate",
            notifyOnFinish: false,
          },
          who.spaceId,
        )
      ).id;
    bots.shared = await bot(anna, "Agente condiviso");
    bots.hidden = await bot(anna, "Agente riservato");
    bots.foreign = await bot(bruno, "Agente di Bruno");
    await rpc(anna, "koalaAccess/grantSet", {
      botId: bots.shared,
      recipient: "everyone",
      level: "full",
    });
    const material = await new EncryptedSecretStore("invented-computer-boot-encryption").put(
      "chiave-aziendale-inventata",
      {
        userId: anna.userId,
        spaceId: anna.spaceId,
        operationId: "test-computer",
        traceId: "test-computer",
        signal: new AbortController().signal,
      },
      { ephemeral: true },
    );
    const provider = "openrouter",
      modelId = "openai/gpt-4o";
    const cid = await seedKoalaCompanyModel(handles.prisma, {
      spaceId: anna.spaceId,
      botId: bots.shared,
      people: [anna.userId, bruno.userId],
      provider,
      modelId,
      material,
    });
    await system.spaceMember.update({
      where: { spaceId_userId: { spaceId: anna.spaceId, userId: anna.userId } },
      data: {
        organizationModelConnectionId: cid,
        organizationModelProvider: provider,
        organizationModelId: modelId,
      },
    });
    // Anna's private chat with the shared agent, and one run of it.
    privateThreadId = (
      await rpc<{ threadId: string }>(anna, "koalaChats/create", {
        botId: bots.shared,
        clientNonce: randomUUID(),
      })
    ).threadId;
    privateRunId = (
      await rpc<{ runId: string }>(anna, "threads/send", {
        botId: bots.shared,
        threadId: privateThreadId,
        text: "Messaggio privato inventato",
        clientNonce: randomUUID(),
      })
    ).runId;
    await handles.awaitIdle?.();
    for (let i = 0; i < 100; i += 1) {
      const run = await system.run.findUniqueOrThrow({ where: { id: privateRunId } });
      if (!(ACTIVE_RUN_STATUSES as readonly string[]).includes(run.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }, 300_000);

  afterAll(async () => {
    await handles?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("turns on the computer of one's own agent and lets it go afterwards", async () => {
    // The private chat's run may have turned the computer on; it starts again from off.
    await rpc(people.anna, "computer/stop", { botId: bots.shared });
    expect((await computerOf(bots.shared)).state).not.toBe("running");
    const answer = await call(people.anna, "computer/boot", { botId: bots.shared });
    expect(answer, answer.text).toMatchObject({ status: 200 });
    expect(JSON.parse(answer.text).json.state).toBe("running");
    // The manual hold is released at once, or the agent's next chat would wait for it to expire.
    const leases = await leasesOf(bots.shared);
    expect(leases).toHaveLength(1);
    expect(leases[0]).toMatchObject({ live: false });
    expect(leases[0]!.runId).toMatch(/^boot:/);
  });

  it("resets the computer of one's own agent", async () => {
    const answer = await call(people.anna, "computer/reset", { botId: bots.shared });
    expect(answer, answer.text).toMatchObject({ status: 200 });
    const leases = await leasesOf(bots.shared);
    expect(leases).toHaveLength(1);
    expect(leases[0]).toMatchObject({ live: false });
    expect(leases[0]!.runId).toMatch(/^reset:/);
  });

  it("lets a colleague turn on a shared agent's computer after a private chat of the owner used it", async () => {
    await rpc(people.anna, "computer/stop", { botId: bots.shared });
    expect((await computerOf(bots.shared)).state).not.toBe("running");
    // Anna's private chat held the computer last; its hold has expired.
    const computer = await computerOf(bots.shared, people.anna, privateRunId);
    const previous = { runId: privateRunId, expiresAt: new Date(Date.now() - 60_000) };
    await system.computerExecutionLease.upsert({
      where: { computerId_botId: { computerId: computer.id, botId: bots.shared } },
      update: previous,
      create: { computerId: computer.id, botId: bots.shared, ...previous },
    });
    const answer = await call(people.bruno, "computer/boot", { botId: bots.shared });
    expect(answer, answer.text).toMatchObject({ status: 200 });
    expect(JSON.parse(answer.text).json.state).toBe("running");
    expect(answer.text).not.toContain(privateRunId);
    expect(answer.text).not.toContain(privateThreadId);
    expect((await computerOf(bots.shared, people.bruno)).homeKey).not.toBe(computer.homeKey);
    expect((await computerOf(bots.shared, people.anna, privateRunId)).executionLeases).toEqual([
      expect.objectContaining(previous),
    ]);
    const leases = await leasesOf(bots.shared, people.bruno);
    expect(leases).toHaveLength(1);
    expect(leases[0]).toMatchObject({ live: false });
    expect(leases[0]!.runId).toMatch(/^boot:/);
  });

  it("starts teaching on a stopped computer of one's own agent", async () => {
    await rpc(people.anna, "computer/stop", { botId: bots.shared });
    const answer = await call(people.anna, "skills/start", {
      botId: bots.shared,
      goal: "Procedura inventata",
    });
    expect(answer, answer.text).toMatchObject({ status: 200 });
    expect((await computerOf(bots.shared)).state).toBe("running");
    const leases = await leasesOf(bots.shared);
    expect(leases).toHaveLength(1);
    expect(leases[0]).toMatchObject({ live: false });
    expect(leases[0]!.runId).toMatch(/^teach:/);
  });

  it("answers 404 to another space and to an agent the person cannot see, and changes nothing", async () => {
    const ghost = `c${randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const before = { foreign: await snapshot(bots.foreign), hidden: await snapshot(bots.hidden) };
    const tries: Array<[Person, string]> = [
      [people.anna, bots.foreign],
      [people.bruno, bots.hidden],
    ];
    for (const [who, botId] of tries) {
      for (const [route, extra] of [
        ["computer/boot", {}],
        ["computer/reset", {}],
        ["computer/status", {}],
        ["skills/start", { goal: "Procedura inventata" }],
      ] as const) {
        const real = await call(who, route, { botId, ...extra });
        const missing = await call(who, route, { botId: ghost, ...extra });
        // Teaching belongs to the owner and administrators: a plain member is refused before any
        // agent is looked up, the same refusal for every identifier.
        const status = who === people.bruno && route === "skills/start" ? 403 : 404;
        expect(real, `${route} ${real.text}`).toMatchObject({ status });
        expect(missing.status).toBe(status);
        sameAnswer(real, botId, missing, ghost);
      }
    }
    expect(await snapshot(bots.foreign)).toBe(before.foreign);
    expect(await snapshot(bots.hidden)).toBe(before.hidden);
  });
});
