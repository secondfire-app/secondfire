import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { LocalArtifactStore } from "@rakazo/adapters";
import { KOALA_PDF_MIME_TYPE } from "@rakazo/core";
import { inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { createDb, runAsSystem, runAsTenant } from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

/**
 * Chat di pratica, blocco A, through the real router and the consultant's RPC gate, on
 * PostgreSQL with the restricted login. Every procedure the consultant may call is tried by
 * people who must get nothing: another practice, another company, a consultant not invited,
 * a guest, a company person not assigned, even with the ids in hand.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practice chat procedures", () => {
  let db: ReturnType<typeof createDb>;
  let root: string;
  let artifacts: LocalArtifactStore;
  let a: KoalaPracticeCompany;
  let b: KoalaPracticeCompany;
  const ids = { p1: "", p2: "", q1: "", version: "", request: "" };
  const router = () =>
    createRouter({ prisma: db.prisma, artifacts, env: {} } as unknown as RouterDeps);
  /** A company person, as their session gives the actor. */
  const company = (on: KoalaPracticeCompany, person: KoalaPracticePerson) =>
    createRouterClient(router(), {
      context: { actor: koalaPracticeActor(on, person), sessionId: "chat-pratica" },
    });
  /** A consultant: the session has no space, as consultant-http.ts builds it. */
  const consultant = (on: KoalaPracticeCompany, person: "consultant" | "otherConsultant") =>
    createRouterClient(router(), {
      context: {
        actor: {
          userId: on.people[person],
          email: `${on.people[person]}@example.test`,
          spaceId: "consultant",
          isDeploymentOwner: false,
        },
        sessionId: "chat-pratica-consulente",
      },
    });
  const pdf = (text: string) => Buffer.from(inventedPdf([[text]])).toString("base64");

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    root = await mkdtemp(join(tmpdir(), "koala-chat-pratica-"));
    artifacts = new LocalArtifactStore(root);
    a = await seedKoalaPracticeCompany(db.prisma, "studio-alfa");
    b = await seedKoalaPracticeCompany(db.prisma, "studio-beta");
    const open = async (on: KoalaPracticeCompany, title: string) =>
      (await company(on, "memberA").practices.create({ clientName: `Cliente ${title}`, title }))
        .practice.id;
    ids.p1 = await open(a, "Bilancio 2026 inventato");
    ids.p2 = await open(a, "Contenzioso inventato");
    ids.q1 = await open(b, "Pratica di un'altra azienda");
    await company(a, "memberA").practices.addPerson({
      practiceId: ids.p1,
      userId: a.people.consultant,
      role: "consultant",
    });
    await company(a, "memberA").practices.addPerson({
      practiceId: ids.p1,
      userId: a.people.guest,
      role: "guest",
    });
    await company(b, "memberA").practices.addPerson({
      practiceId: ids.q1,
      userId: b.people.consultant,
      role: "consultant",
    });
  });
  afterAll(async () => {
    await db?.pool.end();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("gives the consultant the chat of the practice and nothing else", async () => {
    const mine = consultant(a, "consultant");
    const list = await mine.practiceChat.list();
    expect(list.side).toBe("consultant");
    expect(list.companies.map((c) => [c.spaceId, c.chats.map((chat) => chat.practiceId)])).toEqual([
      [a.spaceId, [ids.p1]],
    ]);
    const where = { spaceId: a.spaceId, practiceId: ids.p1 };
    await mine.practiceChat.send({ ...where, text: "Buongiorno, sono il commercialista." });
    await company(a, "memberA").practiceChat.send({
      practiceId: ids.p1,
      text: "Benvenuto nella chat della pratica.",
    });
    const read = await mine.practiceChat.messages(where);
    expect(read.chat).toMatchObject({ side: "consultant", title: "Bilancio 2026 inventato" });
    expect(read.messages.map((m) => [m.side, m.text])).toEqual([
      ["consultant", "Buongiorno, sono il commercialista."],
      ["company", "Benvenuto nella chat della pratica."],
    ]);
    const shared = await mine.practiceChat.upload({
      ...where,
      fileName: "bilancio-inventato.pdf",
      mimeType: KOALA_PDF_MIME_TYPE,
      contentBase64: pdf("Bilancio inventato: utile 1.000 euro."),
      text: "Ecco il bilancio rivisto.",
    });
    ids.version = shared.message.document!.versionId;
    expect(shared.message).toMatchObject({ side: "consultant", text: "Ecco il bilancio rivisto." });
    const documents = await mine.practiceChat.documents(where);
    expect(documents.documents.map((d) => d.versions[0]?.origin)).toEqual(["external"]);
    const file = await company(a, "owner").practiceChat.download({
      practiceId: ids.p1,
      versionId: ids.version,
    });
    expect(Buffer.from(file.contentBase64, "base64").toString("latin1")).toContain("%PDF");
    const request = await company(a, "memberA").practiceChat.openRequest({
      practiceId: ids.p1,
      title: "Serve la visura camerale inventata",
    });
    ids.request = request.request.id;
    await mine.practiceChat.setRequest({ ...where, requestId: ids.request, status: "waiting" });
    expect((await mine.practiceChat.requests(where)).requests.map((r) => r.status)).toEqual([
      "waiting",
    ]);
    expect((await mine.practiceChat.activity(where)).activity.map((x) => x.kind)).toEqual(
      expect.arrayContaining(["document", "request.opened", "request.waiting"]),
    );
    // The practices, their memory and every other procedure stay closed to the consultant.
    await expect(mine.practices.list({})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(mine.practiceSources.list({ practiceId: ids.p1 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(mine.practiceFacts.list({ practiceId: ids.p1 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("answers nothing on every procedure to whoever is not in the chat", async () => {
    const outsiders: Array<[string, ReturnType<typeof company>, string | undefined, string]> = [
      ["consultant, other practice", consultant(a, "consultant"), a.spaceId, ids.p2],
      ["consultant, no company named", consultant(a, "consultant"), undefined, ids.p1],
      ["consultant, other company", consultant(a, "consultant"), b.spaceId, ids.q1],
      ["consultant not invited", consultant(a, "otherConsultant"), a.spaceId, ids.p1],
      ["other company's consultant", consultant(b, "consultant"), a.spaceId, ids.p1],
      ["guest of the practice", company(a, "guest"), undefined, ids.p1],
      ["company person not assigned", company(a, "memberB"), undefined, ids.p1],
      ["other company's owner", company(b, "owner"), a.spaceId, ids.p1],
    ];
    for (const [who, client, spaceId, practiceId] of outsiders) {
      const where = { spaceId, practiceId };
      const calls: Array<[string, () => Promise<unknown>]> = [
        ["messages", () => client.practiceChat.messages(where)],
        ["send", () => client.practiceChat.send({ ...where, text: "intruso" })],
        ["documents", () => client.practiceChat.documents(where)],
        [
          "upload",
          () =>
            client.practiceChat.upload({
              ...where,
              fileName: "intruso.pdf",
              mimeType: KOALA_PDF_MIME_TYPE,
              contentBase64: pdf("intruso"),
            }),
        ],
        ["download", () => client.practiceChat.download({ ...where, versionId: ids.version })],
        ["requests", () => client.practiceChat.requests(where)],
        ["openRequest", () => client.practiceChat.openRequest({ ...where, title: "intruso" })],
        [
          "setRequest",
          () =>
            client.practiceChat.setRequest({ ...where, requestId: ids.request, status: "done" }),
        ],
        ["activity", () => client.practiceChat.activity(where)],
      ];
      for (const [name, call] of calls)
        await expect(
          call().then(
            () => `${who} ${name}: answered`,
            (error: { code?: string }) => `${who} ${name}: ${error.code}`,
          ),
        ).resolves.toBe(`${who} ${name}: NOT_FOUND`);
      // The chat named is not in their list either (the invited consultant only lacks the company).
      if (who !== "consultant, no company named") {
        const listed = await client.practiceChat.list();
        expect(
          listed.companies.flatMap((c) => c.chats.map((chat) => chat.practiceId)),
        ).not.toContain(practiceId);
      }
    }
    // The request was not moved and nothing was written by the outsiders.
    const own = consultant(a, "consultant");
    const where = { spaceId: a.spaceId, practiceId: ids.p1 };
    expect((await own.practiceChat.requests(where)).requests.map((r) => r.status)).toEqual([
      "waiting",
    ]);
    expect((await own.practiceChat.messages(where)).messages.map((m) => m.text)).not.toContain(
      "intruso",
    );
  });

  it("gives each document the level its uploader chose, company or consultant", async () => {
    const mine = consultant(a, "consultant");
    const where = { spaceId: a.spaceId, practiceId: ids.p1 };
    const upload = (client: typeof mine, name: string, level?: "pubblico" | "riservato") =>
      client.practiceChat.upload({
        ...(client === mine ? where : { practiceId: ids.p1 }),
        fileName: `${name}.pdf`,
        mimeType: KOALA_PDF_MIME_TYPE,
        contentBase64: pdf(`${name}: documento inventato.`),
        ...(level ? { level } : {}),
      });
    const secret = await upload(mine, "parere-riservato", "riservato");
    const plain = await upload(company(a, "memberA"), "nota-senza-livello");
    const open = await upload(company(a, "memberA"), "avviso-pubblico", "pubblico");
    expect(
      [secret, plain, open].map((sent) => [
        sent.message.document?.fileName,
        sent.message.document?.level,
      ]),
    ).toEqual([
      ["parere-riservato.pdf", "riservato"],
      ["nota-senza-livello.pdf", "privato"],
      ["avviso-pubblico.pdf", "pubblico"],
    ]);
    // Both sides see the same level on the document and in the list.
    const levels = (
      await company(a, "owner").practiceChat.documents({ practiceId: ids.p1 })
    ).documents.flatMap((d) => d.versions.map((v) => [v.fileName, v.level]));
    expect(levels).toEqual(
      expect.arrayContaining([
        ["parere-riservato.pdf", "riservato"],
        ["nota-senza-livello.pdf", "privato"],
        ["avviso-pubblico.pdf", "pubblico"],
      ]),
    );
    expect(
      (await mine.practiceChat.messages(where)).messages
        .filter((m) => m.document)
        .map((m) => m.document?.level),
    ).toEqual(expect.arrayContaining(["riservato", "privato", "pubblico"]));
    // The choice is an event with the consultant's name.
    const [event] = await runAsSystem(
      "test: the level event",
      () =>
        db.prisma.$queryRaw<Array<{ toLevel: string; actorName: string }>>`
        SELECT e."toLevel", e."actorName" FROM koala_artifact_level_events e
          JOIN koala_source_versions v ON v."artifactId" = e."artifactId"
        WHERE v.id = ${secret.message.document!.versionId}`,
    );
    expect(event).toEqual({ toLevel: "riservato", actorName: "studio-alfa consultant" });
    // The consultant chooses only for their own document, only at upload.
    const artifactOf = (versionId: string) =>
      runAsSystem("test: the file of a version", async () => {
        const [row] = await db.prisma.$queryRaw<Array<{ artifactId: string }>>`
          SELECT "artifactId" FROM koala_source_versions WHERE id = ${versionId}`;
        return row!.artifactId;
      });
    const companyFile = await artifactOf(plain.message.document!.versionId);
    const asConsultant = <T>(work: () => Promise<T>) =>
      runAsTenant({ spaceId: a.spaceId, userId: a.people.consultant }, work);
    await expect(
      asConsultant(
        () => db.prisma
          .$executeRaw`INSERT INTO koala_artifact_levels ("artifactId", "spaceId", level, "uploadedByUserId")
          VALUES (${companyFile}, ${a.spaceId}, 'pubblico', ${a.people.consultant})`,
      ),
    ).rejects.toThrow();
    const ownFile = await artifactOf(secret.message.document!.versionId);
    expect(
      await asConsultant(
        () => db.prisma.$executeRaw`UPDATE koala_artifact_levels SET level = 'pubblico'
          WHERE "artifactId" = ${ownFile}`,
      ),
    ).toBe(0);
  });

  it("limits each person's messages and questions per minute", async () => {
    const own = company(a, "owner");
    for (let sent = 0; sent < 30; sent++)
      await own.practiceChat.send({ practiceId: ids.p2, text: `Messaggio inventato ${sent}` });
    await expect(
      own.practiceChat.send({ practiceId: ids.p2, text: "Uno di troppo" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    // Someone else is not slowed down by it.
    await company(a, "memberA").practiceChat.send({ practiceId: ids.p2, text: "Io scrivo ancora" });
  });

  it("closes the chat, the files and the list at once when the consultant is removed", async () => {
    const mine = consultant(a, "consultant");
    const where = { spaceId: a.spaceId, practiceId: ids.p1 };
    await company(a, "memberA").practices.removePerson({
      practiceId: ids.p1,
      userId: a.people.consultant,
    });
    await expect(mine.practiceChat.messages(where)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      mine.practiceChat.download({ ...where, versionId: ids.version }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(mine.practiceChat.send({ ...where, text: "ancora qui?" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect((await mine.practiceChat.list()).companies).toEqual([]);
    // The company keeps the chat and the document the consultant brought.
    const kept = await company(a, "owner").practiceChat.messages({ practiceId: ids.p1 });
    // Two messages of the first test, one document of the levels' test.
    expect(kept.messages.filter((m) => m.side === "consultant").length).toBe(3);
  });
});
