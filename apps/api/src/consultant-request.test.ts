import { databaseOutage } from "@rakazo/db";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { expect, it, vi } from "vitest";
import { guardConsultantRpc } from "./consultant-access.js";
import { createConsultantBoundary } from "./consultant-http.js";
import { handleHttpError } from "./rpc-errors.js";

function fixture() {
  const getSession = vi.fn(async () => ({
    user: { id: "ordinary", email: "invented@example.test" },
    session: { id: "session" },
  }));
  const findUnique = vi.fn(async () => null);
  const prisma = { consultantAccount: { findUnique } };
  const auth = { api: { getSession }, consumeAccountExportToken: vi.fn(async () => null) };
  const app = new Hono();
  const boundary = createConsultantBoundary(
    app,
    prisma as never,
    auth as never,
    { webOrigin: "http://localhost", passwordAuth: true },
    () => undefined,
  );
  app.use("*", cors({ origin: "http://localhost", credentials: true }));
  app.use("*", boundary.afterCors);
  app.get("/ordinary", async (c) => c.json(await boundary.session(c.req.raw)));
  app.post("/rpc/ordinary", async (c) => {
    const session = await boundary.session(c.req.raw);
    await guardConsultantRpc(prisma as never, session?.user.id, ["bootstrap"]);
    await guardConsultantRpc(prisma as never, session?.user.id, ["me"]);
    return c.json({ ok: true });
  });
  app.post("/rpc/recheck", async (c) => {
    const read = async () => {
      const session = await boundary.session(c.req.raw);
      await guardConsultantRpc(prisma as never, session?.user.id, ["me"]);
    };
    await read();
    await boundary.recheck(read);
    await read();
    return c.json({ ok: true });
  });
  return { app, boundary, getSession, findUnique };
}
it("does not look up sessions or consultant accounts without cookie and authorization headers", async () => {
  const f = fixture();
  await f.app.request("/ordinary");
  expect(f.getSession).not.toHaveBeenCalled();
  expect(f.findUnique).not.toHaveBeenCalled();
});
it("reauthenticates streams with a fresh session and identity decision", async () => {
  const f = fixture();
  expect(
    (
      await f.app.request("/rpc/recheck", {
        method: "POST",
        headers: { authorization: "Bearer invented" },
      })
    ).status,
  ).toBe(200);
  expect(f.getSession).toHaveBeenCalledTimes(2);
  expect(f.findUnique).toHaveBeenCalledTimes(2);
});
it("reuses the HTTP session lookup and scopes the consultant decision to one request", async () => {
  const f = fixture();
  const headers = { cookie: "better-auth.session_token=invented" };
  for (let i = 0; i < 2; i++) await f.app.request("/ordinary", { headers });
  expect(f.getSession).toHaveBeenCalledTimes(2);
  expect(f.findUnique).toHaveBeenCalledTimes(2);
});
it("looks up consultant identity only once through multiple RPC guards", async () => {
  const f = fixture();
  await f.app.request("/rpc/ordinary", {
    method: "POST",
    headers: { authorization: "Bearer invented" },
  });
  expect(f.getSession).toHaveBeenCalledTimes(1);
  expect(f.findUnique).toHaveBeenCalledTimes(1);
});

const authHeaders: Record<string, string>[] = [
  { cookie: "" },
  { cookie: "unrelated=1" },
  { authorization: "" },
];
it.each(authHeaders)("delegates every present auth header to Better Auth: %j", async (headers) => {
  const f = fixture();
  await f.app.request("/ordinary", { headers });
  expect(f.getSession).toHaveBeenCalledOnce();
});
it("expires both request caches before detached work resumes", async () => {
  const f = fixture();
  let release!: () => void;
  let work!: Promise<void>;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.app.get("/detached", async (c) => {
    await f.boundary.session(c.req.raw);
    work = (async () => {
      await wait;
      const session = await f.boundary.session(c.req.raw);
      await guardConsultantRpc(
        { consultantAccount: { findUnique: f.findUnique } } as never,
        session?.user.id,
        ["me"],
      );
    })();
    return c.json({ ok: true });
  });
  await f.app.request("/detached", { headers: { cookie: "better-auth.session_token=invented" } });
  expect(f.getSession).toHaveBeenCalledOnce();
  release();
  await work;
  expect(f.getSession).toHaveBeenCalledTimes(2);
  expect(f.findUnique).toHaveBeenCalledTimes(2);
});
it("rejects a consultant at device authentication even without the general boundary", async () => {
  const f = fixture();
  f.findUnique.mockResolvedValue({ userId: "ordinary" } as never);
  expect(
    await f.boundary.deviceSession(
      new Request("http://localhost/api/devices", {
        headers: { cookie: "better-auth.session_token =invented" },
      }),
    ),
  ).toBeNull();
});

it("keeps CORS on a database error from the consultant boundary", async () => {
  const f = fixture();
  f.findUnique.mockRejectedValue(
    Object.assign(new Error("invented database outage"), { code: "P1001" }),
  );
  f.app.onError(handleHttpError);
  try {
    const response = await f.app.request("/ordinary", {
      headers: { cookie: "better-auth.session_token=invented", origin: "http://localhost" },
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost");
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
  } finally {
    databaseOutage.succeeded();
  }
});
