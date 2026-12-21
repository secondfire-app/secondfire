import { createHash } from "node:crypto";
import { Duplex, Readable } from "node:stream";
import { resolveSupervisorToken } from "@rakazo/core/node/secrets-guard";
import type { Mock } from "vitest";
import { expect } from "vitest";
import type { supervisorApp } from "../index.js";

export async function verifyEngineRoute(
  app: typeof supervisorApp,
  mock: { exec: Mock; inspect: Mock; stdin: string[] },
) {
  const identity = await mock.inspect();
  mock.inspect.mockResolvedValue({ ...identity, State: { StartedAt: "boot" } });
  const request = {
    command: "freefall",
    permission: "preview",
    site: "https://records.example.test",
    company: "Officina Luna",
    label: "Apri scheda D14",
    ref: "e12",
  };
  const send = (body: object, lease: string, route = "freefall") =>
    app.request(`/computers/engine/${route}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${resolveSupervisorToken(process.env)}`,
        "content-type": "application/json",
        "x-rakazo-bot-id": "home",
        "x-rakazo-space-id": "space",
        "x-rakazo-screen-id": "first",
        "x-rakazo-screen-lease-id": lease,
      },
      body: JSON.stringify(body),
    });

  const anonymous = await app.request("/computers/engine/freefall", { method: "POST" });
  expect(anonymous.status).toBe(401);
  expect((await send(request, "run:2", "browser")).status).toBe(400);
  expect((await send(request, "")).status).toBe(400);
  expect((await send({ ...request, permission: "once" }, "run:2")).status).toBe(400);
  expect((await send({ ...request, x: 1 }, "run:2")).status).toBe(400);
  expect(mock.exec).not.toHaveBeenCalled();
  expect(await (await send(request, "run:2")).json()).toMatchObject({ ok: true });
  const command: string[] = mock.exec.mock.calls.at(-1)?.[0].Cmd;
  expect(command.slice(-2)).toEqual(["/opt/secondfire-freefall/page-browser", "freefall"]);
  // The helper refuses every click once Stop marks this lease.
  expect(mock.exec.mock.calls.at(-1)?.[0].Env).toContain(
    `SECONDFIRE_FREEFALL_STOP_KEY=${createHash("sha256").update("run:2").digest("hex")}`,
  );
  expect(command.join(" ")).not.toContain(request.label);
  expect(JSON.parse(mock.stdin.at(-1)!)).toEqual(request);
  mock.exec.mockClear();
  expect(await (await send(request, "run:1")).json()).toMatchObject({ ok: false, stopped: true });
  expect(mock.exec).not.toHaveBeenCalled();

  const confirmed = {
    ...request,
    permission: "once",
    proposal: {
      record: "D14",
      verdict: "confirm",
      fingerprint: "a".repeat(64),
      expiresAt: Date.now() + 10000,
    },
  };
  const login = {
    entry: `${request.site}/`,
    session: "a".repeat(64),
    values: { username: "test@example.test", password: "example-only-value" },
  };
  const submission = {
    ...confirmed,
    login,
    ref: "login",
    proposal: {
      ...confirmed.proposal,
      record: "login",
      path: "/session",
      opens: true,
      button: "Accedi",
    },
  };
  expect((await send({ ...request, login }, "run:2")).status).toBe(400);
  expect((await send({ ...submission, permission: "grant" }, "run:2")).status).toBe(400);
  expect(
    (
      await send(
        { ...submission, login: { ...login, entry: "https://other.example.test/" } },
        "run:2",
      )
    ).status,
  ).toBe(400);
  expect(mock.exec).not.toHaveBeenCalled();
  expect(await (await send(submission, "run:2")).json()).toMatchObject({ ok: true });
  expect(JSON.stringify(mock.exec.mock.calls.at(-1)?.[0])).not.toContain(login.values.password);
  expect(JSON.parse(mock.stdin.at(-1)!)).toEqual(submission);
  mock.exec.mockClear();
  mock.exec.mockRejectedValueOnce(new Error("interrupted"));
  expect(await (await send(confirmed, "run:2")).json()).toEqual({
    ok: false,
    stopped: true,
    uncertain: true,
    error: "freefall_stopped",
  });
  expect(mock.exec).toHaveBeenCalledTimes(1);
  expect(mock.exec.mock.calls[0]?.[0].Cmd).toContain("freefall");
}

// Stop reaches the computer without a live screen and writes its marker as root.
export async function verifyStopRoute(
  app: typeof supervisorApp,
  mock: { exec: Mock; inspect: Mock; stdin: string[] },
) {
  const key = createHash("sha256").update("run:2").digest("hex");
  const send = (body: object, home = "home") =>
    app.request("/computers/engine/freefall", {
      method: "POST",
      headers: {
        authorization: `Bearer ${resolveSupervisorToken(process.env)}`,
        "content-type": "application/json",
        "x-rakazo-bot-id": home,
        "x-rakazo-space-id": "space",
        "x-rakazo-screen-lease-id": "run:2",
      },
      body: JSON.stringify(body),
    });
  const reply = (stdout: string) => ({
    start: async () => Duplex.from({ readable: Readable.from([Buffer.from(stdout)]) }),
    inspect: async () => ({ ExitCode: 0 }),
  });
  const stopped = { ok: true, stopped: true, started: true };
  mock.exec.mockResolvedValueOnce(reply(JSON.stringify(stopped)));
  expect(await (await send({ command: "freefall_stop" })).json()).toEqual(stopped);
  expect(mock.exec.mock.calls.at(-1)?.[0]).toMatchObject({
    Cmd: ["/usr/bin/python3", "-I", "-B", "-S", "/opt/secondfire-freefall/stop.py", key],
    User: "0:0",
    Env: ["LD_PRELOAD="],
  });
  mock.exec.mockResolvedValueOnce(reply('{"ok": true, "stopped": true}'));
  expect(await (await send({ command: "freefall_stop" })).json()).toEqual({ ok: false });
  mock.exec.mockClear();
  expect(await (await send({ command: "freefall_stop" }, "foreign-home")).json()).toEqual({
    ok: false,
  });
  expect(mock.exec).not.toHaveBeenCalled();
}
