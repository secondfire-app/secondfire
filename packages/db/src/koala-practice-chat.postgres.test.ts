import { randomUUID } from "node:crypto";
import { koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import {
  getKoalaPracticeChat,
  listKoalaConsultantPracticeChats,
  listKoalaPracticeChats,
  listKoalaPracticeMessages,
  listKoalaPracticeRequests,
  openKoalaPracticeRequest,
  sendKoalaPracticeMessage,
  setKoalaPracticeRequestStatus,
} from "./koala-practice-chat.js";
import { listKoalaPracticeActivity } from "./koala-practice-chat-activity.js";
import {
  addKoalaPracticePerson,
  createKoalaPractice,
  removeKoalaPracticePerson,
} from "./koala-practices.js";
import type { KoalaPracticeCompany, KoalaPracticePerson } from "./koala-practices.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";
import { addKoalaSourceVersion, koalaSourceFile, listKoalaSources } from "./koala-sources.js";

type Scope = { spaceId: string; userId: string };
type Options = { on?: KoalaPracticeCompany; space?: string; workPractices?: string[] };

/**
 * Chat di pratica, blocco A, on PostgreSQL with the restricted runtime login: two invented
 * companies, two practices, a consultant invited to one practice only, a second consultant of
 * the company not invited, a guest invited to the practice, and the other company's people.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practice chat on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let other: KoalaPracticeCompany;
  let practiceId: string;
  let secondId: string;
  let otherPracticeId: string;
  const as = <T>(
    person: KoalaPracticePerson,
    work: (scope: Scope) => Promise<T>,
    options: Options = {},
  ) => {
    const target = options.on ?? company;
    const scope = {
      spaceId: options.space ?? target.spaceId,
      userId: (options.on ?? company).people[person],
    };
    return runAsTenant({ ...scope, workPractices: options.workPractices }, () => work(scope));
  };
  const outsiders = ["memberB", "guest", "otherGuest", "otherConsultant"] as const;
  const upload = (title: string, origin: "person" | "external", sourceId?: string) => {
    const bytes = inventedPdf([[`${title}: documento inventato della chat.`]]);
    const text = koalaSourceText(bytes, INVENTED_MIME.pdf, `${title}.pdf`);
    return {
      practiceId,
      sourceId,
      title,
      file: { name: `${title}.pdf`, mimeType: INVENTED_MIME.pdf, bytes, storageKey: randomUUID() },
      documentDate: null,
      channel: "upload" as const,
      origin,
      broughtByName: "Commercialista inventato",
      extraction: text.status === "done" ? ("done" as const) : ("unsupported" as const),
      passages: text.passages,
    };
  };

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    company = await seedKoalaPracticeCompany(db.prisma, "chat-uno");
    other = await seedKoalaPracticeCompany(db.prisma, "chat-due");
    const open = (title: string, on = company) =>
      as(
        "memberA",
        (scope) => createKoalaPractice(db.prisma, scope, { clientName: `Cliente ${title}`, title }),
        { on },
      );
    practiceId = (await open("Bilancio inventato 2026")).id;
    secondId = (await open("Dichiarazione inventata")).id;
    otherPracticeId = (await open("Pratica dell'altra azienda", other)).id;
    for (const [person, role] of [
      ["consultant", "consultant"],
      ["guest", "guest"],
    ] as const)
      await as("memberA", (scope) =>
        addKoalaPracticePerson(db.prisma, scope, {
          practiceId,
          userId: company.people[person],
          role,
        }),
      );
    await as(
      "memberA",
      (scope) =>
        addKoalaPracticePerson(db.prisma, scope, {
          practiceId: otherPracticeId,
          userId: other.people.consultant,
          role: "consultant",
        }),
      { on: other },
    );
  });
  afterAll(async () => {
    await db?.pool.end();
  });

  it("shows the chat to the owner, the assigned people and the invited consultant only", async () => {
    const seen = async (person: KoalaPracticePerson, options: Options = {}) =>
      (await as(person, (scope) => listKoalaPracticeChats(db.prisma, scope), options)).map(
        (chat) => chat.practiceId,
      );
    expect(new Set(await seen("owner"))).toEqual(new Set([practiceId, secondId]));
    expect(new Set(await seen("memberA"))).toEqual(new Set([practiceId, secondId]));
    expect(await seen("consultant")).toEqual([practiceId]);
    for (const person of outsiders) expect(await seen(person)).toEqual([]);
    // The other company sees nothing here, and our consultant nothing there.
    expect(await seen("owner", { on: other })).toEqual([otherPracticeId]);
    expect(await seen("consultant", { space: other.spaceId })).toEqual([]);
    // Background work never reads a chat, not even with the practice in its scope.
    expect(await seen("memberA", { workPractices: [practiceId] })).toEqual([]);
    const chat = await as("consultant", (scope) =>
      getKoalaPracticeChat(db.prisma, scope, practiceId),
    );
    expect(chat).toMatchObject({ side: "consultant", title: "Bilancio inventato 2026" });
    expect(chat.people.map((p) => [p.userId, p.side])).toEqual([
      [company.people.memberA, "company"],
      [company.people.consultant, "consultant"],
    ]);
    const mine = await listKoalaConsultantPracticeChats(db.prisma, company.people.consultant);
    expect(mine.map((c) => [c.spaceId, c.chats.map((x) => x.practiceId)])).toEqual([
      [company.spaceId, [practiceId]],
    ]);
    expect(
      await listKoalaConsultantPracticeChats(db.prisma, company.people.otherConsultant),
    ).toEqual([]);
  });

  it("keeps messages between the two sides, with the side written by the database", async () => {
    await as("memberA", (scope) =>
      sendKoalaPracticeMessage(db.prisma, scope, {
        practiceId,
        text: "Buongiorno, ecco la pratica.",
      }),
    );
    const reply = await as("consultant", (scope) =>
      sendKoalaPracticeMessage(db.prisma, scope, { practiceId, text: "Grazie, la guardo oggi." }),
    );
    expect(reply).toMatchObject({ side: "consultant", kind: "person", mine: true });
    const read = await as("owner", (scope) =>
      listKoalaPracticeMessages(db.prisma, scope, practiceId),
    );
    expect(read.map((m) => [m.side, m.text, m.mine])).toEqual([
      ["company", "Buongiorno, ecco la pratica.", false],
      ["consultant", "Grazie, la guardo oggi.", false],
    ]);
    // A consultant who writes the row by hand still lands on the consultant side, never as agent.
    await as(
      "consultant",
      (scope) =>
        db.prisma.$executeRaw`INSERT INTO koala_practice_messages
        (id, "spaceId", "practiceId", kind, "authorUserId", side, text)
        VALUES (${randomUUID()}, ${scope.spaceId}, ${practiceId}, 'person', ${scope.userId}, 'company', 'scritto a mano')`,
    );
    expect(
      (await as("memberA", (scope) => listKoalaPracticeMessages(db.prisma, scope, practiceId)))
        .filter((m) => m.text === "scritto a mano")
        .map((m) => m.side),
    ).toEqual(["consultant"]);
    await expect(
      as(
        "consultant",
        (scope) =>
          db.prisma.$executeRaw`INSERT INTO koala_practice_messages
          (id, "spaceId", "practiceId", kind, "authorUserId", side, text, "replyToId", "agentName")
          VALUES (${randomUUID()}, ${scope.spaceId}, ${practiceId}, 'agent', ${scope.userId}, 'company',
            'finto agente', ${reply.id}, 'Agente')`,
      ),
    ).rejects.toThrow();
    // Nobody rewrites or deletes a message, not even the system.
    await expect(
      runAsSystem(
        "test: rewrite",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_practice_messages SET text = 'cambiato' WHERE id = ${reply.id}`,
      ),
    ).rejects.toThrow(/never rewritten/);
    expect(
      await as(
        "consultant",
        (scope) =>
          db.prisma
            .$executeRaw`DELETE FROM koala_practice_messages WHERE "spaceId" = ${scope.spaceId}`,
      ),
    ).toBe(0);
  });

  it("answers nothing to anyone else, even with the practice id", async () => {
    const tries: Array<[KoalaPracticePerson, Options, string]> = [
      ...outsiders.map((p): [KoalaPracticePerson, Options, string] => [p, {}, practiceId]),
      ["consultant", {}, secondId],
      ["owner", { on: other }, practiceId],
      ["consultant", { on: other }, practiceId],
      ["consultant", { space: other.spaceId }, otherPracticeId],
      ["consultant", {}, otherPracticeId],
      ["memberA", { workPractices: [practiceId] }, practiceId],
    ];
    for (const [person, options, target] of tries) {
      const run = <T>(work: (scope: Scope) => Promise<T>) => as(person, work, options);
      await expect(
        run((s) => listKoalaPracticeMessages(db.prisma, s, target)),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        run((s) => sendKoalaPracticeMessage(db.prisma, s, { practiceId: target, text: "intruso" })),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        run((s) => listKoalaPracticeRequests(db.prisma, s, target)),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        run((s) =>
          openKoalaPracticeRequest(db.prisma, s, { practiceId: target, title: "intruso" }),
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        run((s) => listKoalaPracticeActivity(db.prisma, s, target)),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      // Raw reads return no rows of this practice either.
      expect({
        person,
        rows: await run(
          () =>
            db.prisma.$queryRaw<unknown[]>`SELECT id FROM koala_practice_messages
              WHERE "practiceId" = ${target}
              UNION ALL SELECT id FROM koala_practice_requests WHERE "practiceId" = ${target}`,
        ),
      }).toEqual({ person, rows: [] });
    }
  });

  it("moves requests between open, waiting and done, from both sides", async () => {
    const asked = await as("consultant", (scope) =>
      openKoalaPracticeRequest(db.prisma, scope, {
        practiceId,
        title: "Mandatemi gli estratti conto inventati di marzo",
      }),
    );
    expect(asked).toMatchObject({ side: "consultant", status: "open", updatedByName: null });
    const waiting = await as("memberA", (scope) =>
      setKoalaPracticeRequestStatus(db.prisma, scope, {
        practiceId,
        requestId: asked.id,
        status: "waiting",
      }),
    );
    expect(waiting).toMatchObject({ status: "waiting", updatedByName: "chat-uno memberA" });
    await as("consultant", (scope) =>
      setKoalaPracticeRequestStatus(db.prisma, scope, {
        practiceId,
        requestId: asked.id,
        status: "done",
      }),
    );
    expect(
      (await as("owner", (scope) => listKoalaPracticeRequests(db.prisma, scope, practiceId))).map(
        (r) => [r.title, r.status, r.updatedByName],
      ),
    ).toEqual([["Mandatemi gli estratti conto inventati di marzo", "done", "chat-uno consultant"]]);
    // Moving a request of this chat from another practice's id finds nothing.
    await expect(
      as("memberA", (scope) =>
        setKoalaPracticeRequestStatus(db.prisma, scope, {
          practiceId: secondId,
          requestId: asked.id,
          status: "open",
        }),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // The title never changes, the state only through the policy.
    await expect(
      as(
        "memberA",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_practice_requests SET title = 'altro' WHERE id = ${asked.id}`,
      ),
    ).rejects.toThrow(/only the state/);
    expect(
      await as(
        "otherConsultant",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_practice_requests SET status = 'open' WHERE id = ${asked.id}`,
      ),
    ).toBe(0);
  });

  it("lets the consultant bring a document only as external content of their own", async () => {
    const added = await as("consultant", (scope) =>
      addKoalaSourceVersion(db.prisma, scope, upload("Bilancio rivisto", "external")),
    );
    await as("consultant", (scope) =>
      sendKoalaPracticeMessage(db.prisma, scope, {
        practiceId,
        text: "Vi allego il bilancio rivisto.",
        sourceVersionId: added.versionId,
      }),
    );
    const shared = (
      await as("memberA", (scope) => listKoalaPracticeMessages(db.prisma, scope, practiceId))
    ).find((m) => m.document);
    expect(shared?.document).toMatchObject({ versionId: added.versionId, version: 1 });
    expect(
      await as("owner", (scope) => koalaSourceFile(db.prisma, scope, added.versionId)),
    ).toMatchObject({ fileName: "Bilancio rivisto.pdf" });
    // A person's document, a new version of a company document: refused to the consultant.
    await expect(
      as("consultant", (scope) =>
        addKoalaSourceVersion(db.prisma, scope, upload("Finta persona", "person")),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const companyDoc = await as("memberA", (scope) =>
      addKoalaSourceVersion(db.prisma, scope, upload("Documento dell'azienda", "person")),
    );
    await expect(
      as("consultant", (scope) =>
        addKoalaSourceVersion(
          db.prisma,
          scope,
          upload("Documento dell'azienda", "external", companyDoc.sourceId),
        ),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Nobody else uploads or downloads, even with the version id.
    for (const person of outsiders) {
      await expect(
        as(person, (scope) =>
          addKoalaSourceVersion(db.prisma, scope, upload("Intruso", "external")),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      if (person !== "guest")
        expect(await as(person, (s) => koalaSourceFile(db.prisma, s, added.versionId))).toBeNull();
    }
    expect(
      await as("owner", (s) => koalaSourceFile(db.prisma, s, added.versionId), { on: other }),
    ).toBeNull();
    expect(
      await as("consultant", (s) => listKoalaSources(db.prisma, s, practiceId), {
        space: other.spaceId,
      }),
    ).toEqual([]);
    // A document of another practice cannot be attached here.
    const elsewhere = await as("memberA", (scope) =>
      addKoalaSourceVersion(db.prisma, scope, {
        ...upload("Altrove", "person"),
        practiceId: secondId,
      }),
    );
    await expect(
      as("memberA", (scope) =>
        sendKoalaPracticeMessage(db.prisma, scope, {
          practiceId,
          text: "allegato sbagliato",
          sourceVersionId: elsewhere.versionId,
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows the recent activity of the practice to both sides", async () => {
    const kinds = async (person: KoalaPracticePerson) =>
      (await as(person, (scope) => listKoalaPracticeActivity(db.prisma, scope, practiceId))).map(
        (a) => `${a.kind}:${a.label}`,
      );
    const seen = await kinds("consultant");
    expect(seen).toEqual(
      expect.arrayContaining([
        "document:Bilancio rivisto",
        "request.opened:Mandatemi gli estratti conto inventati di marzo",
        "request.done:Mandatemi gli estratti conto inventati di marzo",
        "person.joined:chat-uno consultant",
      ]),
    );
    expect(await kinds("owner")).toEqual(expect.arrayContaining(seen));
  });

  it("closes the chat at once when the consultant is removed", async () => {
    await as("memberA", (scope) =>
      removeKoalaPracticePerson(db.prisma, scope, {
        practiceId,
        userId: company.people.consultant,
      }),
    );
    await expect(
      as("consultant", (scope) => listKoalaPracticeMessages(db.prisma, scope, practiceId)),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      as("consultant", (scope) =>
        sendKoalaPracticeMessage(db.prisma, scope, { practiceId, text: "ci sono ancora?" }),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(
      await as("consultant", (scope) => listKoalaSources(db.prisma, scope, practiceId)),
    ).toEqual([]);
    expect(await listKoalaConsultantPracticeChats(db.prisma, company.people.consultant)).toEqual(
      [],
    );
    // The company still has the whole history, with the date the consultant left.
    const activity = await as("owner", (scope) =>
      listKoalaPracticeActivity(db.prisma, scope, practiceId),
    );
    expect(activity.map((a) => a.kind)).toContain("person.left");
    // Invited again, then removed from the company: the assignment check closes it too.
    await as("memberA", (scope) =>
      addKoalaPracticePerson(db.prisma, scope, {
        practiceId,
        userId: company.people.consultant,
        role: "consultant",
      }),
    );
    expect(
      (await as("consultant", (scope) => listKoalaPracticeChats(db.prisma, scope))).length,
    ).toBe(1);
    await runAsSystem(
      "test: the owner removes the consultant from the company",
      () =>
        db.prisma
          .$executeRaw`UPDATE koala_consultant_assignments SET "removedAt" = CURRENT_TIMESTAMP
        WHERE "spaceId" = ${company.spaceId} AND "consultantId" = ${company.people.consultant}`,
    );
    expect(await as("consultant", (scope) => listKoalaPracticeChats(db.prisma, scope))).toEqual([]);
  });
});
