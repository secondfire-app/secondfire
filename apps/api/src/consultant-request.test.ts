import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { guardConsultantRpc } from "./consultant-access.js";
import { createConsultantBoundary } from "./consultant-http.js";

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
  return { app, getSession, findUnique };
}
it("does not look up sessions or consultant accounts without a session cookie or bearer", async () => {
  const f = fixture();
  await f.app.request("/ordinary", { headers: { cookie: "unrelated=1" } });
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
