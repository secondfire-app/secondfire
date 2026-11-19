import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import {
  addKoalaPracticePerson,
  bindKoalaPracticeWork,
  createKoalaPractice,
  getKoalaPractice,
  KoalaPracticeError,
  koalaPracticeCandidates,
  koalaWorkPractices,
  listKoalaPractices,
  removeKoalaPracticePerson,
  setKoalaPracticeArchived,
} from "./koala-practices.js";
import type { KoalaPracticeCompany, KoalaPracticePerson } from "./koala-practices.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practices on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let other: KoalaPracticeCompany;
  let practiceId: string;
  const as = <T>(
    person: KoalaPracticePerson,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
    options: { workPractices?: string[]; on?: KoalaPracticeCompany } = {},
  ) => {
    const target = options.on ?? company;
    const scope = { spaceId: target.spaceId, userId: target.people[person] };
    return runAsTenant({ ...scope, workPractices: options.workPractices }, () => work(scope));
  };
  const visible = (person: KoalaPracticePerson, options?: { workPractices?: string[] }) =>
    as(
      person,
      async (scope) => (await listKoalaPractices(db.prisma, scope)).map((p) => p.id),
      options,
    );
  const clientsSeen = (person: KoalaPracticePerson) =>
    as(person, () => db.prisma.$queryRaw<{ id: string }[]>`SELECT id FROM koala_clients`);

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    company = await seedKoalaPracticeCompany(db.prisma, "studio-uno");
    other = await seedKoalaPracticeCompany(db.prisma, "studio-due");
  });
  afterAll(async () => {
    await db?.pool.end();
  });

  it("opens a practice for its creator, the owner, and nobody else yet", async () => {
    const practice = await as("memberA", (scope) =>
      createKoalaPractice(db.prisma, scope, {
        clientName: "Cliente Inventato Uno",
        title: "Contratto di fornitura inventato",
      }),
    );
    practiceId = practice.id;
    expect(practice).toMatchObject({
      clientName: "Cliente Inventato Uno",
      title: "Contratto di fornitura inventato",
      status: "open",
      canManage: true,
    });
    expect(practice.members.map((m) => [m.userId, m.role])).toEqual([
      [company.people.memberA, "member"],
    ]);
    expect(await visible("memberA")).toEqual([practiceId]);
    expect(await visible("owner")).toEqual([practiceId]);
    for (const person of ["memberB", "guest", "consultant"] as const) {
      expect(await visible(person)).toEqual([]);
      expect(await clientsSeen(person)).toEqual([]);
    }
    // Another company sees neither the practice nor its client.
    expect(await visible("owner", undefined)).toContain(practiceId);
    expect(
      await as("owner", async (scope) => listKoalaPractices(db.prisma, scope), { on: other }),
    ).toEqual([]);
  });

  it("lets a manager assign people and invite one guest and one consultant", async () => {
    await as("memberA", (scope) =>
      addKoalaPracticePerson(db.prisma, scope, {
        practiceId,
        userId: company.people.memberB,
        role: "member",
      }),
    );
    await as("memberA", (scope) =>
      addKoalaPracticePerson(db.prisma, scope, {
        practiceId,
        userId: company.people.guest,
        role: "guest",
      }),
    );
    const practice = await as("memberA", (scope) =>
      addKoalaPracticePerson(db.prisma, scope, {
        practiceId,
        userId: company.people.consultant,
        role: "consultant",
      }),
    );
    expect(practice.members.map((m) => m.role)).toEqual([
      "member",
      "member",
      "guest",
      "consultant",
    ]);
    for (const person of ["memberB", "guest", "consultant"] as const)
      expect(await visible(person)).toEqual([practiceId]);
    for (const person of ["otherGuest", "otherConsultant"] as const)
      expect(await visible(person)).toEqual([]);
    expect(await clientsSeen("guest")).toHaveLength(1);
  });

  it("refuses a guest posing as a company person, and guests or consultants managing", async () => {
    await expect(
      as("memberA", (scope) =>
        addKoalaPracticePerson(db.prisma, scope, {
          practiceId,
          userId: company.people.otherGuest,
          role: "member",
        }),
      ),
    ).rejects.toBeInstanceOf(KoalaPracticeError);
    await expect(
      as("memberA", (scope) =>
        addKoalaPracticePerson(db.prisma, scope, {
          practiceId,
          userId: other.people.memberA,
          role: "member",
        }),
      ),
    ).rejects.toBeInstanceOf(KoalaPracticeError);
    for (const person of ["guest", "consultant"] as const) {
      await expect(
        as(person, (scope) =>
          addKoalaPracticePerson(db.prisma, scope, {
            practiceId,
            userId: company.people.otherGuest,
            role: "guest",
          }),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        as(person, (scope) =>
          setKoalaPracticeArchived(db.prisma, scope, { practiceId, archived: true }),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    const candidates = await as("memberA", (scope) =>
      koalaPracticeCandidates(db.prisma, scope, practiceId),
    );
    expect(candidates.map((c) => [c.userId, c.role]).sort()).toEqual(
      [
        [company.people.owner, "member"],
        [company.people.otherGuest, "guest"],
        [company.people.otherConsultant, "consultant"],
      ].sort(),
    );
  });

  it("gives background work only the practices of its chat, routine or delegating run", async () => {
    expect(await visible("owner", { workPractices: [] })).toEqual([]);
    expect(await visible("memberA", { workPractices: [practiceId] })).toEqual([practiceId]);
    // A scope never widens what the person sees.
    expect(await visible("otherGuest", { workPractices: [practiceId] })).toEqual([]);
    expect(await koalaWorkPractices(db.prisma, { threadId: company.threadId })).toEqual([]);
    await as("memberA", (scope) =>
      bindKoalaPracticeWork(db.prisma, scope, { practiceId, threadId: company.threadId }),
    );
    expect(await koalaWorkPractices(db.prisma, { threadId: company.threadId })).toEqual([
      practiceId,
    ]);
    const runs = await runAsSystem("test fixture: a run and its helper", async () => {
      const scope = {
        spaceId: company.spaceId,
        botId: company.botId,
        threadId: company.threadId,
        userId: company.people.owner,
      };
      const task = await db.prisma.task.create({
        data: { ...scope, prompt: "Invented task", status: "waiting_input" },
      });
      const root = await db.prisma.run.create({
        data: { ...scope, taskId: task.id, status: "waiting_input", trigger: "message" },
      });
      const helperThread = await db.prisma.thread.create({
        data: {
          id: randomUUID(),
          spaceId: company.spaceId,
          userId: company.people.owner,
          helperBotId: company.botId,
          isPrimary: false,
        },
      });
      const helper = await db.prisma.run.create({
        data: {
          ...scope,
          threadId: helperThread.id,
          taskId: task.id,
          status: "waiting_input",
          trigger: "delegation",
          delegatedFromRunId: root.id,
        },
      });
      return { root: root.id, helper: helper.id, helperThread: helperThread.id };
    });
    expect(await koalaWorkPractices(db.prisma, { runId: runs.helper })).toEqual([practiceId]);
    expect(await koalaWorkPractices(db.prisma, { threadId: runs.helperThread })).toEqual([]);
    // A guest cannot hand a chat to a practice.
    await expect(
      as("guest", (scope) =>
        bindKoalaPracticeWork(db.prisma, scope, { practiceId, threadId: runs.helperThread }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Background work cannot change a practice even for a manager.
    await expect(
      as(
        "memberA",
        (scope) => setKoalaPracticeArchived(db.prisma, scope, { practiceId, archived: true }),
        { workPractices: [practiceId] },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("removes a person by date and archives without deleting", async () => {
    await as("memberA", (scope) =>
      removeKoalaPracticePerson(db.prisma, scope, { practiceId, userId: company.people.guest }),
    );
    expect(await visible("guest")).toEqual([]);
    const archived = await as("memberA", (scope) =>
      setKoalaPracticeArchived(db.prisma, scope, { practiceId, archived: true }),
    );
    expect(archived.status).toBe("archived");
    expect(await visible("memberB")).toEqual([]);
    expect(
      await as("memberB", async (scope) =>
        (await listKoalaPractices(db.prisma, scope, { includeArchived: true })).map((p) => p.id),
      ),
    ).toEqual([practiceId]);
    expect(await koalaWorkPractices(db.prisma, { threadId: company.threadId })).toEqual([]);
    const rows = await runAsSystem(
      "test assertion: removal keeps rows",
      () =>
        db.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM koala_practice_members
        WHERE "practiceId" = ${practiceId}`,
    );
    expect(rows[0]!.n).toBe(4);
    await as("memberA", (scope) =>
      setKoalaPracticeArchived(db.prisma, scope, { practiceId, archived: false }),
    );
    expect(
      (await as("owner", (scope) => getKoalaPractice(db.prisma, scope, practiceId)))?.status,
    ).toBe("open");
  });
});
