import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { LocalArtifactStore } from "@rakazo/adapters";
import { KOALA_PDF_MIME_TYPE } from "@rakazo/core";
import { inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import {
  createConsultantService,
  createDb,
  koalaResourcePermissions,
  runAsSystem,
} from "@rakazo/db";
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

const WEB = "http://127.0.0.1:55483";
const NEW_EMAIL = `nuovo.commercialista.${randomUUID().slice(0, 8)}@example.test`;

/**
 * Chat di pratica, blocco D, on PostgreSQL with the restricted login: the owner and the
 * administrators see every practice chat; «Invita il commercialista» from a practice brings the
 * consultant into that practice only, with the company's existing invitation; removing them
 * closes everything at once.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practice chat invitations", () => {
  let db: ReturnType<typeof createDb>;
  let root: string;
  let artifacts: LocalArtifactStore;
  let a: KoalaPracticeCompany;
  let b: KoalaPracticeCompany;
  const ids = { p1: "", p2: "", q1: "", newcomer: "" };
  const router = () =>
    createRouter({
      prisma: db.prisma,
      artifacts,
      env: { webOrigin: WEB },
    } as unknown as RouterDeps);
  const company = (on: KoalaPracticeCompany, person: KoalaPracticePerson) =>
    createRouterClient(router(), {
      context: { actor: koalaPracticeActor(on, person), sessionId: "inviti" },
    });
  const consultantOf = (userId: string) =>
    createRouterClient(router(), {
      context: {
        actor: {
          userId,
          email: `${userId}@example.test`,
          spaceId: "consultant",
          isDeploymentOwner: false,
        },
        sessionId: "inviti-consulente",
      },
    });
  const chatsOf = async (client: ReturnType<typeof company>) =>
    (await client.practiceChat.list()).companies.flatMap((c) =>
      c.chats.map((chat) => chat.practiceId),
    );
  const emailOf = (userId: string) =>
    runAsSystem(
      "test: an invented account's email",
      async () => (await db.prisma.user.findUniqueOrThrow({ where: { id: userId } })).email,
    );
  const tokenOf = (url: string) => url.split("/").at(-1)!;

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    root = await mkdtemp(join(tmpdir(), "koala-chat-inviti-"));
    artifacts = new LocalArtifactStore(root);
    a = await seedKoalaPracticeCompany(db.prisma, "inviti-alfa");
    b = await seedKoalaPracticeCompany(db.prisma, "inviti-beta");
    const open = async (on: KoalaPracticeCompany, title: string) =>
      (await company(on, "memberA").practices.create({ clientName: `Cliente ${title}`, title }))
        .practice.id;
    ids.p1 = await open(a, "Bilancio inventato");
    ids.p2 = await open(a, "Successione inventata");
    ids.q1 = await open(b, "Pratica dell'altra azienda");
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

  it("shows every practice chat to the owner and the administrators", async () => {
    expect(new Set(await chatsOf(company(a, "owner")))).toEqual(new Set([ids.p1, ids.p2]));
    expect(await chatsOf(company(a, "memberB"))).toEqual([]);
    await runAsSystem(
      "test: memberB becomes an administrator",
      () =>
        db.prisma.$executeRaw`INSERT INTO koala_company_admins ("spaceId", "userId")
        VALUES (${a.spaceId}, ${a.people.memberB})`,
    );
    expect(new Set(await chatsOf(company(a, "memberB")))).toEqual(new Set([ids.p1, ids.p2]));
    // Their own company only.
    expect(await chatsOf(company(b, "owner"))).toEqual([ids.q1]);
  });

  it("adds a consultant of the company at once, to that practice only", async () => {
    const email = await emailOf(a.people.otherConsultant);
    const added = await company(a, "memberA").practiceChat.inviteConsultant({
      practiceId: ids.p1,
      email: email.toUpperCase(),
    });
    expect(added).toEqual({ status: "added", url: null, expiresAt: null });
    expect(await chatsOf(consultantOf(a.people.otherConsultant))).toEqual([ids.p1]);
  });

  it("invites a new consultant with the owner's invitation, to that practice only", async () => {
    // Only the owner brings a new consultant into the company, as today.
    await expect(
      company(a, "memberA").practiceChat.inviteConsultant({ practiceId: ids.p2, email: NEW_EMAIL }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const invited = await company(a, "owner").practiceChat.inviteConsultant({
      practiceId: ids.p2,
      email: NEW_EMAIL,
    });
    expect(invited.status).toBe("invited");
    expect(invited.url).toMatch(/\/consultant\/invite\//);
    expect(
      (await company(a, "memberA").practiceChat.invites({ practiceId: ids.p2 })).invites.map(
        (i) => i.email,
      ),
    ).toEqual([NEW_EMAIL]);
    // The new consultant registers with the invitation, as the existing page does.
    await createConsultantService(db.prisma).register({
      token: tokenOf(invited.url!),
      email: NEW_EMAIL,
      name: "Commercialista Inventato",
      passwordHash: "hash-inventato",
      firm: "Studio Inventato",
      profession: "Commercialista",
    });
    ids.newcomer = await runAsSystem(
      "test: the new consultant",
      async () => (await db.prisma.user.findFirstOrThrow({ where: { email: NEW_EMAIL } })).id,
    );
    expect(await chatsOf(consultantOf(ids.newcomer))).toEqual([ids.p2]);
    const members = (await company(a, "owner").practices.list({})).practices.find(
      (p) => p.id === ids.p2,
    )!.members;
    expect(members.map((m) => [m.userId, m.role])).toContainEqual([ids.newcomer, "consultant"]);
    expect(
      (await company(a, "owner").practiceChat.invites({ practiceId: ids.p2 })).invites,
    ).toEqual([]);
  });

  it("lets a consultant of another company accept, and take only the practice named", async () => {
    const email = await emailOf(b.people.consultant);
    const invited = await company(a, "owner").practiceChat.inviteConsultant({
      practiceId: ids.p1,
      email,
    });
    expect(invited.status).toBe("invited");
    await consultantOf(b.people.consultant).consultant.acceptInvite({
      token: tokenOf(invited.url!),
    });
    expect(new Set(await chatsOf(consultantOf(b.people.consultant)))).toEqual(
      new Set([ids.q1, ids.p1]),
    );
  });

  it("does not bring a cancelled invitation into the practice", async () => {
    const email = await emailOf(a.people.consultant);
    // Make them not yet of the company, so the owner's invitation is needed.
    await runAsSystem(
      "test: not yet a consultant of the company",
      () =>
        db.prisma
          .$executeRaw`UPDATE koala_consultant_assignments SET "removedAt" = CURRENT_TIMESTAMP
        WHERE "spaceId" = ${a.spaceId} AND "consultantId" = ${a.people.consultant}`,
    );
    const invited = await company(a, "owner").practiceChat.inviteConsultant({
      practiceId: ids.p2,
      email,
    });
    const [pending] = (await company(a, "owner").practiceChat.invites({ practiceId: ids.p2 }))
      .invites;
    await company(a, "owner").practiceChat.cancelInvite({
      practiceId: ids.p2,
      inviteId: pending!.id,
    });
    await consultantOf(a.people.consultant).consultant.acceptInvite({
      token: tokenOf(invited.url!),
    });
    expect(await chatsOf(consultantOf(a.people.consultant))).toEqual([]);
    // Invitations stay with the company: the consultant cannot see or make them.
    const own = consultantOf(a.people.consultant);
    await expect(own.practiceChat.invites({ practiceId: ids.p2 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      own.practiceChat.inviteConsultant({ practiceId: ids.p2, email: "altro@example.test" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("closes chat, files and list at once when the consultant is removed", async () => {
    const newcomer = consultantOf(ids.newcomer);
    const where = { spaceId: a.spaceId, practiceId: ids.p2 };
    const shared = await newcomer.practiceChat.upload({
      ...where,
      fileName: "nota.pdf",
      mimeType: KOALA_PDF_MIME_TYPE,
      contentBase64: Buffer.from(inventedPdf([["Nota inventata"]])).toString("base64"),
    });
    const versionId = shared.message.document!.versionId;
    // The conversation is open: messages read, the file downloads.
    await newcomer.practiceChat.messages(where);
    await newcomer.practiceChat.download({ ...where, versionId });
    await expect(
      newcomer.practiceChat.download({ ...where, practiceId: ids.p1, versionId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const reserved = await newcomer.practiceChat.upload({
      ...where,
      fileName: "riservato.pdf",
      mimeType: KOALA_PDF_MIME_TYPE,
      contentBase64: Buffer.from(inventedPdf([["Altro documento inventato"]])).toString("base64"),
    });
    const restrictedVersion = reserved.message.document!.versionId;
    const [restricted] = await runAsSystem(
      "test: identify the document to reserve",
      () =>
        db.prisma.$queryRaw<
          { artifactId: string }[]
        >`SELECT "artifactId" FROM koala_source_versions WHERE id=${restrictedVersion}`,
    );
    await koalaResourcePermissions(db.prisma).change(
      { spaceId: a.spaceId, userId: a.people.owner },
      {
        kind: "document",
        resource: restricted!.artifactId,
        recipient: "person",
        who: a.people.memberA,
        allow: true,
      },
    );
    await expect(
      newcomer.practiceChat.download({ ...where, versionId: restrictedVersion }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await company(a, "memberA").practices.removePerson({
      practiceId: ids.p2,
      userId: ids.newcomer,
    });
    for (const call of [
      () => newcomer.practiceChat.messages(where),
      () => newcomer.practiceChat.download({ ...where, versionId }),
      () => newcomer.practiceChat.send({ ...where, text: "ancora?" }),
      () => newcomer.practiceChat.requests(where),
      () => newcomer.practiceChat.activity(where),
      () => newcomer.practiceChat.documents(where),
    ])
      await expect(call()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await chatsOf(newcomer)).toEqual([]);
    // Removed from the company by the owner: the other consultant loses their practice too.
    await company(a, "owner").consultantAdmin.remove({ consultantId: a.people.otherConsultant });
    expect(await chatsOf(consultantOf(a.people.otherConsultant))).toEqual([]);
    await expect(
      consultantOf(a.people.otherConsultant).practiceChat.messages({
        spaceId: a.spaceId,
        practiceId: ids.p1,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
