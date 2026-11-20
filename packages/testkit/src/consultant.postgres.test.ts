import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { createApp } from "@rakazo/api/app";
import type { RpcOutput, RpcPath } from "@rakazo/contracts";
import { appContract } from "@rakazo/contracts";
import { asSystem, createDb, migrateKoalaContent, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const origin = "http://127.0.0.1:54639";
const password = "invented-password12";
const allowed = new Set(
  [
    "status",
    "profile",
    "companies",
    "documents",
    "document",
    "comments",
    "comment",
    "removeComment",
    "markRead",
    "previewInvite",
    "acceptInvite",
  ]
    .map((p) => `consultant/${p}`)
    // Koala fork, chat di pratica: each one checks the invitation to the practice in the database.
    .concat(
      [
        "list",
        "messages",
        "send",
        "documents",
        "upload",
        "download",
        "requests",
        "openRequest",
        "setRequest",
        "activity",
        "model",
        "connectModel",
        "beginOAuth",
        "submitOAuthCode",
        "completeOAuth",
        "finishOAuth",
        "cancelOAuth",
      ].map((p) => `practiceChat/${p}`),
    ),
);
function paths(node: object, prefix = ""): string[] {
  if ("~orpc" in node) return [prefix];
  return Object.entries(node).flatMap(([key, value]) =>
    value && typeof value === "object" ? paths(value, prefix ? `${prefix}/${key}` : key) : [],
  );
}

suite("Koala consultant isolation through real HTTP and PostgreSQL", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let db: typeof handles.prisma;
  let owner: string, peer: string, consultant: string, other: string;
  let spaceId: string, otherSpaceId: string, ownerId: string, consultantId: string, otherId: string;
  let pageId: string, privatePage: string;
  const dir = mkdtempSync(path.join(tmpdir(), "koala-consultant-test-"));
  const tag = Date.now().toString(36);
  const raw = (cookie: string, route: string, input: unknown = {}, space = spaceId) =>
    handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        cookie,
        origin,
        "content-type": "application/json",
        ...(space ? { "x-rakazo-space-id": space } : {}),
      },
      body: JSON.stringify({
        json:
          route === "consultantAdmin/invite"
            ? { email: `consultant-${tag}@example.test`, ...(input as object) }
            : input,
      }),
    });
  const rpc = async <P extends RpcPath>(
    cookie: string,
    route: P,
    input: unknown = {},
    space = spaceId,
  ): Promise<RpcOutput<P>> => {
    const res = await raw(cookie, route, input, space);
    const body = (await res.json()) as { json: RpcOutput<P> };
    expect(res.status, JSON.stringify(body)).toBe(200);
    return body.json;
  };
  const signup = async (name: string) => {
    const res = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name, email: `${name}-${tag}@example.test`, password }),
    });
    expect(res.status).toBe(200);
    return sessionCookieHeader(res);
  };
  beforeAll(async () => {
    process.env.BETTER_AUTH_URL = origin;
    process.env.WEB_ORIGIN = origin;
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-consultant-encryption",
      dataDir: dir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
    });
    db = asSystem(handles.prisma);
    owner = await signup("Owner");
    peer = await signup("Peer");
    const me = await rpc(owner, "me", {}, "");
    ownerId = me.userId;
    spaceId = me.spaceId;
    const peerMe = await rpc(peer, "me", {}, "");
    otherSpaceId = peerMe.spaceId;
    const register = async (name: string) => {
      const email = `${name.toLowerCase()}-${tag}@example.test`;
      const invitation = await rpc(owner, "consultantAdmin/invite", { email });
      const response = await handles.app.request("/api/consultant/register", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ name, email, password, token: invitation.token }),
      });
      expect(response.status, await response.text()).toBe(200);
      const login = await handles.app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      expect(login.status).toBe(200);
      return {
        cookie: sessionCookieHeader(login),
        userId: (await db.user.findUniqueOrThrow({ where: { email } })).id,
      };
    };
    const first = await register("Consultant"),
      second = await register("Other");
    consultant = first.cookie;
    consultantId = first.userId;
    other = second.cookie;
    otherId = second.userId;
    const space = await db.space.findUniqueOrThrow({ where: { id: spaceId } });
    await db.member.create({
      data: {
        id: `peer-member-${tag}`,
        userId: peerMe.userId,
        organizationId: space.organizationId,
        role: "member",
        createdAt: new Date(),
      },
    });
    pageId = (
      await db.page.create({
        data: {
          spaceId,
          userId: ownerId,
          title: "Invented balance",
          versions: {
            create: [
              {
                version: 1,
                title: "Invented balance",
                code: "compiled-one",
                source: "secret source",
              },
              { version: 2, title: "Old draft", code: "other-version", source: "other source" },
            ],
          },
        },
      })
    ).id;
    privatePage = (await db.page.create({ data: { spaceId, userId: ownerId, title: "Private" } }))
      .id;
    await db.consultantShare.create({
      data: { pageId, spaceId, consultantId, sharedByUserId: ownerId },
    });
    await db.consultantShare.create({
      data: { pageId, spaceId, consultantId: otherId, sharedByUserId: ownerId },
    });
  });
  afterAll(async () => {
    await handles?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  it("encrypts existing work text with the company key and keeps consultant reads usable", async () => {
    const encrypted = createDb(process.env.DATABASE_URL!, { encryptContent: true });
    try {
      await runAsSystem("test work-text rollout on synthetic rows", async () => {
        const db = encrypted.prisma;
        const page = await db.page.create({
          data: {
            spaceId,
            userId: ownerId,
            title: "Prospetto inventato",
            versions: {
              create: {
                version: 1,
                title: "Bozza inventata",
                source: "Sorgente inventato",
                code: "Codice inventato",
              },
            },
          },
        });
        try {
          const share = await db.consultantShare.create({
            data: { pageId: page.id, spaceId, consultantId, sharedByUserId: ownerId },
          });
          const comment = await db.consultantComment.create({
            data: { shareId: share.id, authorUserId: consultantId, text: "Domanda inventata" },
          });
          const stored = () =>
            db.$queryRaw<
              Array<{ title: string; source: string; code: string; text: string }>
            >`SELECT p.title,v.source,v.code,c.text FROM pages p JOIN page_versions v ON v."pageId"=p.id JOIN koala_consultant_comments c ON c.id=${comment.id} WHERE p.id=${page.id}`;
          const [fresh] = await stored();
          expect(Object.values(fresh!).every((v) => v.startsWith("rkz1:"))).toBe(true);
          await db.$executeRaw`UPDATE page_versions SET source='Sorgente storico' WHERE "pageId"=${page.id}`;
          await db.$executeRaw`UPDATE koala_consultant_comments SET text='Domanda storica' WHERE id=${comment.id}`;
          const preview = await migrateKoalaContent(db, { mode: "encrypt", dryRun: true });
          expect(
            preview.find((row) => row.table === "koala_consultant_comments")?.updated,
          ).toBeGreaterThan(0);
          expect((await stored())[0]?.text).toBe("Domanda storica");
          await migrateKoalaContent(db, { mode: "encrypt" });
          expect(Object.values((await stored())[0]!).every((v) => v.startsWith("rkz1:"))).toBe(
            true,
          );
          expect(
            (await migrateKoalaContent(db, { mode: "encrypt" })).every((row) => row.updated === 0),
          ).toBe(true);
          expect(
            (await db.pageVersion.findFirstOrThrow({ where: { pageId: page.id } })).source,
          ).toBe("Sorgente storico");
          expect(
            await rpc(consultant, "consultant/document", { spaceId, pageId: page.id }),
          ).toMatchObject({ title: "Prospetto inventato", code: "Codice inventato" });
          expect(
            JSON.stringify(
              await rpc(consultant, "consultant/comments", { spaceId, pageId: page.id }),
            ),
          ).toContain("Domanda storica");
        } finally {
          await db.page.delete({ where: { id: page.id } });
        }
      });
    } finally {
      await encrypted.prisma.$disconnect();
      await encrypted.pool.end();
    }
  });
  it("does not read an unshared document", async () => {
    expect(
      (await raw(consultant, "consultant/document", { spaceId, pageId: privatePage })).status,
    ).toBe(404);
  });
  it("does not read a document from another company", async () => {
    expect(
      (await raw(consultant, "consultant/document", { spaceId: otherSpaceId, pageId })).status,
    ).toBe(404);
  });
  it("returns only the current compiled document", async () => {
    const result = await rpc(consultant, "consultant/document", { spaceId, pageId });
    expect(result).toEqual({
      title: "Invented balance",
      code: "compiled-one",
      version: 1,
      updatedAt: expect.any(String),
    });
    expect(JSON.stringify(result)).not.toMatch(/secret source|other-version|versions|userId|email/);
  });
  it("keeps explicitly shared documents readable without exposing their hidden agent author", async () => {
    const bot = await db.bot.create({
      data: { spaceId, userId: ownerId, name: "Hidden legal agent", color: "violet" },
    });
    try {
      await db.page.update({ where: { id: pageId }, data: { botId: bot.id } });
      const documents = await rpc(consultant, "consultant/documents", { spaceId });
      expect(documents.find((page) => page.pageId === pageId)?.author).toEqual({
        name: "Owner",
        color: null,
        koalaAppearance: null,
      });
      expect(JSON.stringify(documents)).not.toContain("Hidden legal agent");
      expect(JSON.stringify(documents)).not.toContain(bot.id);
      expect(await rpc(consultant, "consultant/document", { spaceId, pageId })).toMatchObject({
        code: "compiled-one",
      });
    } finally {
      await db.page.update({ where: { id: pageId }, data: { botId: null } });
      await db.bot.delete({ where: { id: bot.id } });
    }
  });
  it("does not read after share revocation, including comments", async () => {
    await rpc(owner, "consultantShares/set", { pageId, consultantId, shared: false });
    try {
      for (const route of ["document", "comments"])
        expect((await raw(consultant, `consultant/${route}`, { spaceId, pageId })).status).toBe(
          404,
        );
    } finally {
      await rpc(owner, "consultantShares/set", { pageId, consultantId, shared: true });
    }
  });
  it("does not read after assignment revocation, including comments", async () => {
    await rpc(owner, "consultantAdmin/remove", { consultantId });
    try {
      for (const route of ["document", "comments"])
        expect((await raw(consultant, `consultant/${route}`, { spaceId, pageId })).status).toBe(
          404,
        );
    } finally {
      const invite = await rpc(owner, "consultantAdmin/invite");
      await rpc(consultant, "consultant/acceptInvite", { token: invite.token });
      await rpc(owner, "consultantShares/set", { pageId, consultantId, shared: true });
    }
  });
  it("keeps conversations apart and never starts an agent", async () => {
    const before = await db.run.count();
    await rpc(consultant, "consultant/comment", { spaceId, pageId, text: "<b>Plain question</b>" });
    const mine = await rpc(consultant, "consultant/comments", { spaceId, pageId });
    expect(mine.comments.some((c) => c.text === "<b>Plain question</b>" && c.mine)).toBe(true);
    const theirs = await rpc(other, "consultant/comments", { spaceId, pageId });
    expect(theirs.comments).toHaveLength(0);
    expect(await db.run.count()).toBe(before);
    expect(JSON.stringify(mine)).not.toMatch(/authorUserId|consultantId|email|botId/);
  });
  it("rejects more than 4000 characters", async () => {
    expect(
      (await raw(consultant, "consultant/comment", { spaceId, pageId, text: "x".repeat(4001) }))
        .status,
    ).toBe(400);
  });
  it("refuses sharing by another member", async () => {
    expect(
      (await raw(peer, "consultantShares/set", { pageId, consultantId, shared: true })).status,
    ).toBe(404);
  });
  it("refuses comments to another member", async () => {
    expect((await raw(peer, "consultantShares/comments", { pageId, consultantId })).status).toBe(
      404,
    );
  });
  it("refuses invitations to a non-owner", async () => {
    expect((await raw(peer, "consultantAdmin/invite")).status).toBe(403);
  });
  it("lets the consultant reach the practice chat, which then finds nothing not shared", async () => {
    expect((await raw(consultant, "practiceChat/list", {})).status).toBe(200);
    expect(
      (
        await raw(consultant, "practiceChat/messages", {
          spaceId: "missing",
          practiceId: "missing",
        })
      ).status,
    ).toBe(404);
  });
  it.each(paths(appContract).filter((p) => !allowed.has(p)))(
    "rejects consultant RPC %s before the handler",
    async (route) => {
      expect((await raw(consultant, route)).status).toBe(403);
    },
  );
  it.each([
    "/api/devices",
    "/api/devices/register",
    "/api/v1/account/export",
    "/api/auth/update-user",
    "/api/auth/organization/create",
  ])("rejects consultant HTTP %s", async (url) => {
    const response = await handles.app.request(url, {
      method: "POST",
      headers: { cookie: consultant, origin, "content-type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(403);
  });
  it("limits comment writing", async () => {
    let limited = false;
    for (let i = 0; i < 25; i++) {
      const res = await raw(other, "consultant/comment", {
        spaceId,
        pageId,
        text: "Invented question",
      });
      if (res.status === 429) {
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });
  it("rejects wrong, expired and used invitation tokens", async () => {
    expect(
      (await raw(consultant, "consultant/acceptInvite", { token: "x".repeat(43) })).status,
    ).toBe(404);
    for (const state of ["expired", "used"]) {
      const invite = await rpc(owner, "consultantAdmin/invite");
      const { createHash } = await import("node:crypto");
      await db.consultantInvite.update({
        where: { tokenHash: createHash("sha256").update(invite.token).digest("hex") },
        data: state === "expired" ? { expiresAt: new Date(0) } : { usedAt: new Date() },
      });
      expect(
        (await raw(consultant, "consultant/acceptInvite", { token: invite.token })).status,
      ).toBe(404);
    }
  });
  it("previews a valid consultant invitation without an account", async () => {
    const invite = await rpc(owner, "consultantAdmin/invite");
    const response = await raw("", "consultant/previewInvite", { token: invite.token });
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    expect(body).toEqual({ json: { name: expect.any(String) } });
    expect(
      (
        await raw("", "consultant/previewInvite", {
          token: invite.token,
          padding: "x".repeat(3000),
        })
      ).status,
    ).toBe(413);
  });
  it("refuses an existing complete account", async () => {
    const invite = await rpc(owner, "consultantAdmin/invite");
    const response = await raw(peer, "consultant/acceptInvite", { token: invite.token });
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("Questo indirizzo ha già un account Koala completo");
  });
  it("lists only permitted metadata and records read markers", async () => {
    expect(await rpc(consultant, "consultant/status")).toEqual({ consultant: true });
    const companies = await rpc(consultant, "consultant/companies");
    expect(
      companies.every((company) => Object.keys(company).sort().join() === "name,spaceId"),
    ).toBe(true);
    const profile = await rpc(consultant, "consultant/profile");
    expect(profile.name).toBe("Consultant");
    const rows = await rpc(consultant, "consultant/documents", { spaceId });
    expect(rows.map((row) => row.pageId)).toEqual([pageId]);
    expect(JSON.stringify(rows)).not.toMatch(/userId|email|source|botId/);
    const conversation = await rpc(consultant, "consultant/comments", { spaceId, pageId });
    await rpc(consultant, "consultant/markRead", {
      spaceId,
      pageId,
      through: conversation.through,
      version: 1,
    });
    await db.page.update({ where: { id: pageId }, data: { currentVersion: 2 } });
    expect((await rpc(consultant, "consultant/documents", { spaceId }))[0]?.changed).toBe(true);
    await db.page.update({ where: { id: pageId }, data: { currentVersion: 1 } });
  });
  it("lets only the page creator manage shares and their conversation", async () => {
    await rpc(owner, "consultantShares/set", { pageId: privatePage, consultantId, shared: true });
    expect(
      (await rpc(owner, "consultantShares/forPage", { pageId: privatePage })).find(
        (p) => p.consultantId === consultantId,
      )?.shared,
    ).toBe(true);
    await rpc(owner, "consultantShares/comment", {
      pageId: privatePage,
      consultantId,
      text: "Invented response",
    });
    expect(
      (await rpc(consultant, "consultant/comments", { spaceId, pageId: privatePage })).comments[0]
        ?.text,
    ).toBe("Invented response");
    await rpc(owner, "consultantShares/set", { pageId: privatePage, consultantId, shared: false });
    expect(
      (await raw(consultant, "consultant/comments", { spaceId, pageId: privatePage })).status,
    ).toBe(404);
  });
  it("permits account creation with closed signups only through a valid consultant invite", async () => {
    const { createApp } = await import("@rakazo/api/app");
    const closed = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-consultant-encryption",
      dataDir: path.join(dir, "closed"),
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "false",
    });
    const post = (url: string, data: unknown, cookie = "") =>
      closed.app.request(url, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(data),
      });
    try {
      const input = {
        email: `closed-${tag}@example.test`,
        name: "Invited consultant",
        password,
        firm: "Invented firm",
        profession: "Commercialista",
      };
      expect((await post("/api/auth/sign-up/email", input)).status).toBeGreaterThanOrEqual(400);
      expect((await post("/api/consultant/register", input)).status).toBe(400);
      expect(
        (await post("/api/consultant/register", { ...input, token: "x".repeat(43) })).status,
      ).toBe(404);
      const invite = await rpc(owner, "consultantAdmin/invite", { email: input.email });
      expect(
        (await post("/api/consultant/register", { ...input, token: invite.token })).status,
      ).toBe(200);
      expect(
        (
          await post("/api/consultant/register", {
            ...input,
            email: `replay-${tag}@example.test`,
            token: invite.token,
          })
        ).status,
      ).toBe(404);
      const user = await db.user.findUniqueOrThrow({ where: { email: input.email } });
      expect(await db.spaceMember.count({ where: { userId: user.id } })).toBe(0);
      expect(await db.consultantAccount.count({ where: { userId: user.id } })).toBe(1);
      const login = await post("/api/auth/sign-in/email", { email: input.email, password });
      expect(login.status).toBe(200);
      const cookie = sessionCookieHeader(login);
      expect((await post("/rpc/consultant/companies", { json: {} }, cookie)).status).toBe(200);
      expect((await post("/rpc/bootstrap", { json: {} }, cookie)).status).toBe(403);
      expect(await db.spaceMember.count({ where: { userId: user.id } })).toBe(0);
    } finally {
      await closed.stop();
    }
  });
  it("consumes an invitation only once under concurrent acceptance", async () => {
    const invite = await rpc(owner, "consultantAdmin/invite");
    const responses = await Promise.all([
      raw(consultant, "consultant/acceptInvite", { token: invite.token }),
      raw(consultant, "consultant/acceptInvite", { token: invite.token }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);
  });
  it("caps open invitations at twenty", async () => {
    await rpc(owner, "consultantAdmin/cancelInvites");
    for (let i = 0; i < 20; i++) await rpc(owner, "consultantAdmin/invite");
    expect((await raw(owner, "consultantAdmin/invite")).status).toBe(409);
    await rpc(owner, "consultantAdmin/cancelInvites");
  });
  it("rejects device enrollment and account export for a consultant session", async () => {
    for (const url of [
      "/api/devices",
      "/api/account/export?token=unused",
      "/api/v1/artifacts/private",
    ])
      expect((await handles.app.request(url, { headers: { cookie: consultant } })).status).toBe(
        403,
      );
  });
  it("rejects a valid account export token even without a session cookie", async () => {
    const { createAuth } = await import("../../auth/src/index.js");
    const auth = createAuth(db, {
      secret: "invented-export-test-secret-32-characters",
      baseURL: origin,
      webOrigin: origin,
      signupsEnabled: "false",
      signupAllowlist: "",
    });
    try {
      const token = await auth.issueAccountExportToken(consultantId);
      const response = await handles.app.request(`/api/account/export?token=${token}`);
      expect(response.status).toBe(403);
      expect(response.headers.get("content-type")).not.toContain("zip");
    } finally {
      auth.disposeOidcDiscovery();
    }
  });
  it("caps active consultants at twenty and leaves the invitation unused", async () => {
    const invite = await rpc(owner, "consultantAdmin/invite", {
      email: `capacity-over-${tag}@example.test`,
    });
    const ids: string[] = [];
    try {
      const count = await db.consultantAssignment.count({ where: { spaceId, removedAt: null } });
      for (let i = count; i < 20; i++) {
        const id = `capacity-${tag}-${i}`;
        ids.push(id);
        await db.user.create({
          data: {
            id,
            name: "Invented consultant",
            email: `${id}@example.test`,
            emailVerified: false,
            consultantAccount: { create: {} },
          },
        });
        await db.consultantAssignment.create({
          data: { spaceId, consultantId: id, invitedByUserId: ownerId },
        });
      }
      expect((await raw(owner, "consultantAdmin/invite")).status).toBe(409);
      const response = await handles.app.request("/api/consultant/register", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Over capacity",
          email: `capacity-over-${tag}@example.test`,
          password,
          token: invite.token,
        }),
      });
      expect(response.status).toBe(409);
      expect(await db.user.count({ where: { email: `capacity-over-${tag}@example.test` } })).toBe(
        0,
      );
    } finally {
      await db.user.deleteMany({ where: { id: { in: ids } } });
    }
  });
  it("reports unread questions per recipient without clearing other conversations", async () => {
    const page = await db.page.create({
      data: { spaceId, userId: ownerId, title: "Recipient markers" },
    });
    try {
      for (const id of [consultantId, otherId]) {
        await rpc(owner, "consultantShares/set", {
          pageId: page.id,
          consultantId: id,
          shared: true,
        });
        const share = await db.consultantShare.findUniqueOrThrow({
          where: { pageId_consultantId: { pageId: page.id, consultantId: id } },
        });
        await db.consultantComment.create({
          data: { shareId: share.id, authorUserId: id, text: "A separate question" },
        });
      }
      const recipients = () => rpc(owner, "consultantShares/forPage", { pageId: page.id });
      expect(
        (await recipients())
          .filter((p) => [consultantId, otherId].includes(p.consultantId))
          .map((p) => p.unread),
      ).toEqual([true, true]);
      const comments = await rpc(owner, "consultantShares/comments", {
        pageId: page.id,
        consultantId,
      });
      await rpc(owner, "consultantShares/markRead", {
        pageId: page.id,
        consultantId,
        through: comments.through,
        version: comments.version,
      });
      const rows = await recipients();
      expect(rows.find((p) => p.consultantId === consultantId)?.unread).toBe(false);
      expect(rows.find((p) => p.consultantId === otherId)?.unread).toBe(true);
      const share = await db.consultantShare.findUniqueOrThrow({
        where: { pageId_consultantId: { pageId: page.id, consultantId } },
      });
      await db.consultantComment.create({
        data: { shareId: share.id, authorUserId: ownerId, text: "Company reply" },
      });
      expect((await recipients()).find((p) => p.consultantId === consultantId)?.unread).toBe(false);
      await rpc(owner, "consultantShares/set", {
        pageId: page.id,
        consultantId: otherId,
        shared: false,
      });
      expect((await recipients()).find((p) => p.consultantId === otherId)).toMatchObject({
        shared: false,
        unread: false,
      });
    } finally {
      await db.page.delete({ where: { id: page.id } });
    }
  });
  it("limits invitation acceptance attempts", async () => {
    let limited = false;
    for (let i = 0; i < 12; i++) {
      const response = await raw(consultant, "consultant/acceptInvite", { token: "y".repeat(43) });
      if (response.status === 429) {
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });
});
