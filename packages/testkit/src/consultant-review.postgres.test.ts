import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { createApp } from "@rakazo/api/app";
import type { RpcOutput, RpcPath } from "@rakazo/contracts";
import { asSystem, createConsultantService, createPool, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("consultant security review through real registration and HTTP", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let db: typeof handles.prisma;
  let owner: string, peer: string, ownerId: string, peerId: string, spaceId: string;
  let consultant: { id: string; email: string; cookie: string };
  let pageId: string;
  const tag = Date.now().toString(36);
  const password = "invented-password12";
  const origin = "http://127.0.0.1:54639";
  const dir = mkdtempSync(path.join(tmpdir(), "consultant-review-"));
  const email = (name: string) => `${name}-${tag}@example.test`;
  const post = async (route: string, data: unknown, cookie = "", scope = spaceId) =>
    handles.app.request(route, {
      method: "POST",
      headers: {
        cookie,
        origin,
        "content-type": "application/json",
        "x-rakazo-space-id": scope ?? "",
      },
      body: JSON.stringify(data),
    });
  const raw = (cookie: string, route: string, data: unknown = {}) =>
    post(`/rpc/${route}`, { json: data }, cookie);
  const rpc = async <P extends RpcPath>(
    cookie: string,
    route: P,
    data: unknown = {},
  ): Promise<RpcOutput<P>> => {
    const response = await raw(cookie, route, data);
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    return body.json;
  };
  const invite = (address: string) => rpc(owner, "consultantAdmin/invite", { email: address });
  const register = (address: string, token: string) =>
    post("/api/consultant/register", {
      name: "Consulente inventato",
      email: address,
      token,
      password,
    });
  const enroll = async (name: string) => {
    const address = email(name);
    expect((await register(address, (await invite(address)).token)).status).toBe(200);
    const login = await post("/api/auth/sign-in/email", { email: address, password });
    expect(login.status).toBe(200);
    return {
      email: address,
      id: (await db.user.findUniqueOrThrow({ where: { email: address } })).id,
      cookie: sessionCookieHeader(login),
    };
  };
  const share = (cookie: string, id: string, person = consultant.id, shared = true) =>
    rpc(cookie, "consultantShares/set", { pageId: id, consultantId: person, shared });
  beforeAll(async () => {
    process.env.BETTER_AUTH_URL = origin;
    process.env.WEB_ORIGIN = origin;
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-review-encryption",
      dataDir: dir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
    });
    db = asSystem(handles.prisma);
    owner = sessionCookieHeader(
      await post("/api/auth/sign-up/email", { name: "Owner", email: email("owner"), password }),
    );
    const me = await rpc(owner, "me");
    ownerId = me.userId;
    spaceId = me.spaceId;
    peer = sessionCookieHeader(
      await post("/api/auth/sign-up/email", { name: "Peer", email: email("peer"), password }),
    );
    peerId = (await db.user.findUniqueOrThrow({ where: { email: email("peer") } })).id;
    const link = await rpc(owner, "spaces/invites/create", { spaceId });
    const joined = await post(
      "/rpc/spaces/invites/accept",
      { json: { token: new URL(link.url).pathname.split("/").at(-1) } },
      peer,
      "",
    );
    expect(joined.status, await joined.text()).toBe(200);
    consultant = await enroll("consultant");
    pageId = (
      await db.page.create({
        data: {
          spaceId,
          userId: ownerId,
          title: "Invented review",
          versions: {
            create: { version: 1, title: "Invented review", source: "private", code: "compiled" },
          },
        },
      })
    ).id;
    await share(owner, pageId);
  });
  afterAll(async () => {
    await handles?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const blockedHttp = [
    ["POST", "/api/auth/delete-user"],
    ["POST", "/api/auth/update-user"],
    ["GET", "/api/auth/list-sessions"],
    ["GET", "/api/auth/organization/list"],
    ["GET", "/api/monitoring/config"],
  ] as const;
  const cookieVariants = [
    ["space before equals", (cookie: string) => cookie.replace("=", " =")],
    ["tab before equals", (cookie: string) => cookie.replace("=", "\t=")],
    ["leading whitespace", (cookie: string) => `  ${cookie}`],
    ["multiple cookies", (cookie: string) => `unrelated=1; ${cookie.replace("=", " =")}; other=2`],
  ] as const;
  it.each(cookieVariants)(
    "denies forbidden HTTP routes with a real consultant session: %s",
    async (_name, format) => {
      const cookie = format(consultant.cookie);
      const session = await handles.app.request("/api/auth/get-session", { headers: { cookie } });
      expect((await session.json()).user.id).toBe(consultant.id);
      for (const [method, route] of blockedHttp)
        expect(
          (
            await handles.app.request(route, {
              method,
              headers: { cookie, origin, "content-type": "application/json" },
              ...(method === "POST"
                ? { body: JSON.stringify({ password: "invalid", name: "Forbidden" }) }
                : {}),
            })
          ).status,
          route,
        ).toBe(403);
    },
  );
  it.each([false, true])(
    "rejects protected routes with duplicate session cookies (real first: %s)",
    async (realFirst) => {
      const fake = `${consultant.cookie.split("=")[0]}=invented-invalid-session`;
      const cookie = (realFirst ? [consultant.cookie, fake] : [fake, consultant.cookie]).join("; ");
      const session = await (
        await handles.app.request("/api/auth/get-session", { headers: { cookie } })
      ).json();
      // Better Auth chooses the first duplicate; the boundary must make the same decision.
      expect(session?.user?.id ?? null).toBe(realFirst ? consultant.id : null);
      for (const [method, route] of blockedHttp) {
        const response = await handles.app.request(route, {
          method,
          headers: { cookie, origin, "content-type": "application/json" },
          ...(method === "POST" ? { body: "{}" } : {}),
        });
        if (session) expect(response.status, route).toBe(403);
        else if (route === "/api/monitoring/config") {
          // This endpoint also serves anonymous login pages; an invalid first cookie is anonymous.
          expect(await response.json()).toEqual(await (await handles.app.request(route)).json());
        } else expect(response.status, route).toBeGreaterThanOrEqual(400);
      }
    },
  );
  it.each([false, true])(
    "denies protected routes with a real Bearer session (also cookie: %s)",
    async (withCookie) => {
      const authorization = `Bearer ${decodeURIComponent(
        consultant.cookie
          .split("; ")
          .find((cookie) => cookie.startsWith("better-auth.session_token="))!
          .slice("better-auth.session_token=".length),
      )}`;
      const headers = {
        authorization,
        ...(withCookie ? { cookie: consultant.cookie } : {}),
        origin,
        "content-type": "application/json",
      };
      const session = await (
        await handles.app.request("/api/auth/get-session", { headers })
      ).json();
      expect(session.user.id).toBe(consultant.id);
      for (const [method, route] of blockedHttp)
        expect(
          (
            await handles.app.request(route, {
              method,
              headers,
              ...(method === "POST" ? { body: "{}" } : {}),
            })
          ).status,
          route,
        ).toBe(403);
    },
  );
  it("denies device pairing to a real consultant session", async () => {
    expect((await post("/api/devices/pair", {}, consultant.cookie)).status).toBe(403);
  });
  it("keeps CORS on a trusted origin's forbidden request while rejecting authenticated preflight", async () => {
    const route = "/api/auth/delete-user";
    const headers = { origin, "access-control-request-method": "POST" };
    const anonymous = await handles.app.request(route, { method: "OPTIONS", headers });
    expect(anonymous.status).toBe(204);
    expect(anonymous.headers.get("access-control-allow-origin")).toBe(origin);
    expect(anonymous.headers.get("access-control-allow-credentials")).toBe("true");
    const authenticated = await handles.app.request(route, {
      method: "OPTIONS",
      headers: { ...headers, cookie: consultant.cookie },
    });
    expect(authenticated.status).toBe(403);
    const forbidden = await post(route, {}, consultant.cookie);
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("access-control-allow-origin")).toBe(origin);
    expect(forbidden.headers.get("access-control-allow-credentials")).toBe("true");
  });
  const allowedPaths = [
    ["GET", "/api/auth/get-session"],
    ["GET", "/api/v1/assets/page-runtime.js"],
    ["POST", "/api/auth/sign-out"],
    ["POST", "/api/auth/change-password"],
    ["POST", "/api/auth/revoke-other-sessions"],
    ...[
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
    ].map((name) => ["POST", `/rpc/consultant/${name}`]),
  ];
  it.each(allowedPaths)(
    "rejects noncanonical paths and methods for %s %s",
    async (method, route) => {
      const variants = [
        [method, `${route}/`],
        [method, route!.replaceAll("/", "//")],
        [method, route!.includes(".js") ? route!.replace(".js", "%2ejs") : `${route}%2e`],
        [method, route!.toUpperCase()],
        ["HEAD", route],
        ["OPTIONS", route],
      ];
      for (const [verb, url] of variants) {
        const response = await handles.app.request(`http://localhost${url}`, {
          method: verb,
          headers: { cookie: consultant.cookie, origin, "content-type": "application/json" },
          ...(verb === "POST" ? { body: '{"json":{}}' } : {}),
        });
        expect(response.status, `${verb} ${url}`).toBe(403);
      }
    },
  );
  it("proves fork RLS isolates an unfiltered query, but upstream page RLS blocks even the shared document", async () => {
    const other = await enroll("rls-other");
    const company = await db.space.findUniqueOrThrow({ where: { id: spaceId } });
    const another = await db.space.create({
      data: {
        id: `other-company-${tag}`,
        name: "Other invented company",
        organizationId: company.organizationId,
      },
    });
    const privatePage = await db.page.create({
      data: { spaceId, userId: ownerId, title: "Not shared with this consultant" },
    });
    const otherPage = await db.page.create({
      data: { spaceId: another.id, userId: ownerId, title: "Other company" },
    });
    try {
      await share(owner, privatePage.id, other.id);
      await db.consultantAssignment.create({
        data: { spaceId: another.id, consultantId: other.id, invitedByUserId: ownerId },
      });
      const otherShare = await db.consultantShare.create({
        data: {
          spaceId: another.id,
          pageId: otherPage.id,
          consultantId: other.id,
          sharedByUserId: ownerId,
        },
      });
      const ownShare = await db.consultantShare.findUniqueOrThrow({
        where: { pageId_consultantId: { pageId, consultantId: consultant.id } },
      });
      const privateShare = await db.consultantShare.findUniqueOrThrow({
        where: { pageId_consultantId: { pageId: privatePage.id, consultantId: other.id } },
      });
      const comments = await Promise.all(
        [ownShare, privateShare, otherShare].map((row) =>
          db.consultantComment.create({
            data: { shareId: row.id, authorUserId: ownerId, text: "Invented RLS probe" },
          }),
        ),
      );
      try {
        await runAsTenant({ spaceId, userId: consultant.id }, async () => {
          // Intentionally omit every where clause: PostgreSQL, not service code, filters rows.
          expect((await handles.prisma.consultantShare.findMany()).map((row) => row.id)).toEqual([
            ownShare.id,
          ]);
          expect((await handles.prisma.consultantComment.findMany()).map((row) => row.id)).toEqual([
            comments[0]!.id,
          ]);
          expect(await handles.prisma.page.findMany()).toEqual([]);
          expect(await handles.prisma.pageVersion.findMany()).toEqual([]);
        });
        expect(
          (await rpc(consultant.cookie, "consultant/document", { spaceId, pageId })).code,
        ).toBe("compiled");
      } finally {
        await db.consultantComment.deleteMany({
          where: { id: { in: comments.map((row) => row.id) } },
        });
      }
    } finally {
      await db.page.deleteMany({ where: { id: { in: [privatePage.id, otherPage.id] } } });
      await db.space.delete({ where: { id: another.id } });
      await db.user.delete({ where: { id: other.id } });
    }
  });
  it("creates a consultant through registration without a personal space and records registration and sign-in", async () => {
    expect(await db.spaceMember.count({ where: { userId: consultant.id } })).toBe(0);
    expect(await db.consultantAccount.count({ where: { userId: consultant.id } })).toBe(1);
    for (const type of ["auth.sign_up", "auth.sign_in"])
      expect(
        await db.securityEvent.count({ where: { userId: consultant.id, type } }),
      ).toBeGreaterThan(0);
  });
  it("applies both migrations twice on the real schema and preserves assignments when their inviter is deleted", async () => {
    const pool = createPool(process.env.DATABASE_MIGRATION_URL!);
    try {
      for (const migration of [
        "29990104000000_koala_consultants",
        "29990104010000_consultant_review",
      ])
        for (let repeat = 0; repeat < 2; repeat++)
          await pool.query(
            readFileSync(
              new URL(`../../db/prisma/migrations/${migration}/migration.sql`, import.meta.url),
              "utf8",
            ),
          );
      const inviter = await db.user.create({
        data: { id: `inviter-${tag}`, email: email("inviter"), name: "Former inviter" },
      });
      await db.consultantAssignment.update({
        where: { spaceId_consultantId: { spaceId, consultantId: consultant.id } },
        data: { invitedByUserId: inviter.id },
      });
      await db.user.delete({ where: { id: inviter.id } });
      expect(
        (
          await db.consultantAssignment.findUniqueOrThrow({
            where: { spaceId_consultantId: { spaceId, consultantId: consultant.id } },
          })
        ).invitedByUserId,
      ).toBeNull();
      expect(
        await db.consultantShare.count({ where: { pageId, consultantId: consultant.id } }),
      ).toBe(1);
    } finally {
      await pool.end();
    }
  });
  it("rejects a different invite email without consuming the token, and accepts case-insensitive equality", async () => {
    const address = email("bound");
    const link = await invite(address.toUpperCase());
    expect((await register(email("interceptor"), link.token)).status).toBe(403);
    expect(await db.user.count({ where: { email: email("interceptor") } })).toBe(0);
    expect((await register(address, link.token)).status).toBe(200);
  });
  it("rejects accepting another email's invitation through an existing consultant session", async () => {
    const link = await invite(email("someone-else"));
    expect(
      (await raw(consultant.cookie, "consultant/acceptInvite", { token: link.token })).status,
    ).toBe(403);
  });
  it("shows the consultant email only to the space owner, never to a different page creator", async () => {
    for (const rows of [
      await rpc(owner, "consultantAdmin/list"),
      await rpc(owner, "consultantShares/forPage", { pageId }),
    ])
      expect(rows.find((p) => p.consultantId === consultant.id)).toMatchObject({
        email: consultant.email,
      });
    expect(
      JSON.stringify(await rpc(consultant.cookie, "consultant/documents", { spaceId })),
    ).not.toContain(consultant.email);
    const page = await db.page.create({
      data: { spaceId, userId: peerId, title: "Member-owned document" },
    });
    try {
      const people = await rpc(peer, "consultantShares/forPage", { pageId: page.id });
      expect(people.find((p) => p.consultantId === consultant.id)).toMatchObject({
        name: "Consulente inventato",
      });
      expect(people.every((p) => !("email" in p))).toBe(true);
    } finally {
      await db.page.delete({ where: { id: page.id } });
    }
  });
  it("creates only one account for two concurrent registrations of one token", async () => {
    const address = email("concurrent");
    const link = await invite(address);
    const results = await Promise.all([
      register(address, link.token),
      register(address, link.token),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await db.user.count({ where: { email: address } })).toBe(1);
  });
  it("rejects a complete account at registration without consuming the invite", async () => {
    const link = await invite(email("peer"));
    const response = await register(email("peer"), link.token);
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("Questo indirizzo ha già un account Koala completo");
    expect((await raw("", "consultant/previewInvite", { token: link.token })).status).toBe(200);
    expect(await db.consultantAccount.count({ where: { userId: peerId } })).toBe(0);
  });
  it("tells an existing consultant to sign in without consuming the invite", async () => {
    const link = await invite(consultant.email);
    const response = await register(consultant.email, link.token);
    expect(response.status).toBe(409);
    expect(await response.text()).toContain(
      "Hai già un account consulente: entra e accetta l'invito",
    );
    await rpc(consultant.cookie, "consultant/acceptInvite", { token: link.token });
  });
  it.each(["company", "consultant"])(
    "a %s reply reads previous comments only in that conversation",
    async (side) => {
      const pages = await Promise.all(
        ["Reply target", "Other conversation"].map((title) =>
          db.page.create({ data: { spaceId, userId: ownerId, title } }),
        ),
      );
      const send = (asCompany: boolean, id: string, text: string) =>
        asCompany
          ? rpc(owner, "consultantShares/comment", {
              pageId: id,
              consultantId: consultant.id,
              text,
            })
          : rpc(consultant.cookie, "consultant/comment", { spaceId, pageId: id, text });
      const read = (id: string) =>
        side === "company"
          ? rpc(owner, "consultantShares/comments", { pageId: id, consultantId: consultant.id })
          : rpc(consultant.cookie, "consultant/comments", { spaceId, pageId: id });
      const documents = () =>
        side === "company"
          ? rpc(owner, "consultantShares/list")
          : rpc(consultant.cookie, "consultant/documents", { spaceId });
      try {
        for (const page of pages) {
          await share(owner, page.id);
          await send(side !== "company", page.id, "Unread incoming question");
        }
        const target = pages[0]!,
          other = pages[1]!;
        expect((await read(target.id)).comments[0]?.unread).toBe(true);
        await send(side === "company", target.id, "My reply");
        const comments = (await read(target.id)).comments;
        expect(comments.every((comment) => !comment.unread)).toBe(true);
        expect(comments.at(-1)).toMatchObject({ mine: true, unread: false });
        expect((await documents()).find((row) => row.pageId === target.id)?.newComments).toBe(0);
        expect((await read(other.id)).comments[0]?.unread).toBe(true);
        await send(side === "company", other.id, "My other reply");
        if (side === "company")
          expect((await rpc(owner, "consultantShares/summary")).unread).toBe(false);
        await send(side !== "company", target.id, "A later question");
        expect((await read(target.id)).comments.at(-1)).toMatchObject({
          mine: false,
          unread: true,
        });
        expect((await documents()).find((row) => row.pageId === target.id)?.newComments).toBe(1);
      } finally {
        await db.page.deleteMany({ where: { id: { in: pages.map((page) => page.id) } } });
      }
    },
  );
  it("restores the previous conversation after real API revocation and resharing", async () => {
    await rpc(consultant.cookie, "consultant/comment", {
      spaceId,
      pageId,
      text: "A preserved question",
    });
    await share(owner, pageId, consultant.id, false);
    expect((await raw(consultant.cookie, "consultant/comments", { spaceId, pageId })).status).toBe(
      404,
    );
    await share(owner, pageId);
    expect(
      (await rpc(consultant.cookie, "consultant/comments", { spaceId, pageId })).comments.some(
        (c) => c.text === "A preserved question",
      ),
    ).toBe(true);
  });
  it("lets the owner revoke another creator's share without granting access to that conversation", async () => {
    const page = await db.page.create({ data: { userId: peerId, spaceId, title: "Peer page" } });
    await share(peer, page.id);
    expect(
      (
        await raw(owner, "consultantShares/comments", {
          pageId: page.id,
          consultantId: consultant.id,
        })
      ).status,
    ).toBe(404);
    await share(owner, page.id, consultant.id, false);
    expect(
      (await raw(consultant.cookie, "consultant/comments", { spaceId, pageId: page.id })).status,
    ).toBe(404);
  });
  it("excludes departed creators from both consultant document counts until they rejoin", async () => {
    const page = await db.page.create({
      data: { userId: peerId, spaceId, title: "Counted only while member" },
    });
    await share(peer, page.id);
    const counts = async () =>
      Promise.all([
        rpc(owner, "consultantAdmin/list"),
        rpc(owner, "consultantShares/forPage", { pageId }),
      ]).then((lists) =>
        lists.map((rows) => rows.find((row) => row.consultantId === consultant.id)!.documents),
      );
    const before = await counts();
    await rpc(peer, "spaces/members/leave", { spaceId });
    try {
      expect(await counts()).toEqual(before.map((value) => value - 1));
    } finally {
      const link = await rpc(owner, "spaces/invites/create", { spaceId });
      expect(
        (
          await post(
            "/rpc/spaces/invites/accept",
            { json: { token: new URL(link.url).pathname.split("/").at(-1) } },
            peer,
            "",
          )
        ).status,
      ).toBe(200);
    }
    expect(await counts()).toEqual(before);
    await share(peer, page.id, consultant.id, false);
  });
  it("does not count a share whose page belongs to another company", async () => {
    const company = await db.space.findUniqueOrThrow({ where: { id: spaceId } });
    const other = await db.space.create({
      data: {
        id: `moved-company-${tag}`,
        name: "Moved page company",
        organizationId: company.organizationId,
      },
    });
    const page = await db.page.create({
      data: { spaceId, userId: ownerId, title: "Moved document" },
    });
    const counts = async () =>
      (
        await Promise.all([
          rpc(owner, "consultantAdmin/list"),
          rpc(owner, "consultantShares/forPage", { pageId }),
        ])
      ).map((rows) => rows.find((row) => row.consultantId === consultant.id)!.documents);
    try {
      await share(owner, page.id);
      const before = await counts();
      // Simulate a stale share without reading text encrypted for the original company.
      const moved = await db.page.updateMany({
        where: { id: page.id },
        data: { spaceId: other.id },
      });
      expect(moved.count).toBe(1);
      expect(await counts()).toEqual(before.map((count) => count - 1));
    } finally {
      await db.page.deleteMany({ where: { id: page.id } });
      await db.space.delete({ where: { id: other.id } });
    }
  });
  it("hides documents and comments when their creator leaves through the real API", async () => {
    const page = await db.page.create({
      data: { userId: peerId, spaceId, title: "Departing creator" },
    });
    await share(peer, page.id);
    await rpc(peer, "spaces/members/leave", { spaceId });
    expect(
      (await rpc(consultant.cookie, "consultant/documents", { spaceId })).some(
        (p) => p.pageId === page.id,
      ),
    ).toBe(false);
    for (const route of ["document", "comments"])
      expect(
        (await raw(consultant.cookie, `consultant/${route}`, { spaceId, pageId: page.id })).status,
      ).toBe(404);
    await share(owner, page.id, consultant.id, false);
  });
  it("hides document lists and documents while the company is being deleted", async () => {
    await db.space.update({ where: { id: spaceId }, data: { deletingAt: new Date() } });
    try {
      for (const route of ["documents", "document", "comments"])
        expect(
          (await raw(consultant.cookie, `consultant/${route}`, { spaceId, pageId })).status,
        ).toBe(404);
    } finally {
      await db.space.update({ where: { id: spaceId }, data: { deletingAt: null } });
    }
  });
  it("reads without waiting for the exclusive space lock and rejects identity before acquiring it", async () => {
    const pool = createPool(process.env.DATABASE_MIGRATION_URL!);
    const conn = await pool.connect();
    const key = `koala-consultant:${spaceId}`;
    await conn.query("SELECT pg_advisory_lock(hashtext($1))", [key]);
    const read = raw(consultant.cookie, "consultant/documents", { spaceId });
    const denied = createConsultantService(handles.prisma)
      .invite(
        { userId: consultant.id, email: consultant.email, spaceId, isDeploymentOwner: false },
        origin,
        email("forged"),
      )
      .then(
        () => "allowed",
        () => "denied",
      );
    try {
      expect(
        await Promise.race([
          read.then((r) => r.status),
          new Promise((resolve) => setTimeout(() => resolve("blocked"), 1500)),
        ]),
      ).toBe(200);
      expect(
        await Promise.race([
          denied,
          new Promise((resolve) => setTimeout(() => resolve("blocked"), 1500)),
        ]),
      ).toBe("denied");
    } finally {
      await conn.query("SELECT pg_advisory_unlock(hashtext($1))", [key]);
      await Promise.all([read, denied]);
      conn.release();
      await pool.end();
    }
  });
  it("lets consultants change password and revoke only their other sessions", async () => {
    const person = await enroll("security");
    const second = sessionCookieHeader(
      await post("/api/auth/sign-in/email", { email: person.email, password }),
    );
    expect((await post("/api/auth/revoke-other-sessions", {}, person.cookie)).status).toBe(200);
    expect((await raw(second, "consultant/status")).status).toBe(401);
    expect(
      (
        await post(
          "/api/auth/change-password",
          {
            currentPassword: password,
            newPassword: "invented-new-password12",
            revokeOtherSessions: true,
          },
          person.cookie,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await post("/api/auth/sign-in/email", {
          email: person.email,
          password: "invented-new-password12",
        })
      ).status,
    ).toBe(200);
  });
  it("removes the consultant and cancels their open email-bound invitations through the API", async () => {
    const person = await enroll("removed");
    const link = await invite(person.email);
    await share(owner, pageId, person.id);
    await rpc(owner, "consultantAdmin/remove", { consultantId: person.id });
    expect(await db.consultantAccount.count({ where: { userId: person.id } })).toBe(1);
    expect(await db.user.count({ where: { id: person.id, email: person.email } })).toBe(1);
    expect((await raw(person.cookie, "consultant/document", { spaceId, pageId })).status).toBe(404);
    expect(
      (await raw(person.cookie, "consultant/acceptInvite", { token: link.token })).status,
    ).toBe(404);
    expect(
      await db.securityEvent.count({
        where: { userId: ownerId, type: "consultant.assignment.removed", spaceId },
      }),
    ).toBeGreaterThan(0);
  });
  it("shares the 30-request registration limit across canonical and encoded paths with CORS", async () => {
    const address = email("throttled-registration");
    const invitation = await invite(address);
    const { createApp } = await import("@rakazo/api/app");
    const limited = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-review-encryption",
      dataDir: path.join(dir, "throttle"),
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      webOrigin: origin,
    });
    const paths = ["/api/consultant/register", "/api/consultant/registe%72"];
    const request = (route: string, data: unknown) =>
      limited.app.request(route, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify(data),
      });
    try {
      for (let n = 0; n < 30; n++) expect((await request(paths[n % 2]!, {})).status).toBe(400);
      for (const route of [...paths].reverse()) {
        const response = await request(route, {
          token: invitation.token,
          name: "Throttled",
          email: address,
          password,
        });
        expect(response.status, route).toBe(429);
        expect(response.headers.get("retry-after")).toBe("60");
        expect(response.headers.get("access-control-allow-origin")).toBe(origin);
        expect(response.headers.get("access-control-allow-credentials")).toBe("true");
      }
      expect(await db.user.count({ where: { email: address } })).toBe(0);
      expect((await limited.app.request("/api/auth/get-session")).status).toBe(200);
    } finally {
      await limited.stop();
    }
  });
  it("denies forbidden HTTP routes with real __Secure- cookies and whitespace variants", async () => {
    const { createApp } = await import("@rakazo/api/app");
    const secure = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-review-encryption",
      dataDir: path.join(dir, "secure"),
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      authUrl: "https://secure.example.test",
      webOrigin: origin,
    });
    try {
      const login = await secure.app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ email: consultant.email, password }),
      });
      expect(login.status).toBe(200);
      const cookie = sessionCookieHeader(login);
      expect(cookie).toContain("__Secure-better-auth.session_token=");
      for (const [, format] of cookieVariants) {
        const headers = { cookie: format(cookie), origin, "content-type": "application/json" };
        const session = await secure.app.request("/api/auth/get-session", { headers });
        expect((await session.json()).user.id).toBe(consultant.id);
        for (const [method, route] of blockedHttp)
          expect(
            (
              await secure.app.request(route, {
                method,
                headers,
                ...(method === "POST" ? { body: "{}" } : {}),
              })
            ).status,
            route,
          ).toBe(403);
      }
    } finally {
      await secure.stop();
    }
  });
});
