import { PILOT_TURN_MS } from "@secondfire/core";
import { resolveSupervisorToken } from "@secondfire/core/node/secrets-guard";
import type { Mock } from "vitest";
import { expect, vi } from "vitest";
import { computerNetworkOwnerFor } from "../computer-spec.js";
import { dataDir } from "../context.js";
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

  // A Pilot job reads through the same door, and a gesture cut off halfway may have landed.
  const point = { kind: "click", x: 4, y: 4 };
  const sites = ["https://shop.example"];
  const check = { command: "freefall_pilot", op: "check", gesture: point, sites };
  const act = {
    ...check,
    op: "act",
    job: "job-1",
    own: { wrote: [], shown: [] },
    seal: "a".repeat(64),
    pin: "b".repeat(64),
    submits: false,
    expiresAt: Date.now() + 10000,
  };
  const start = {
    command: "freefall_pilot",
    op: "start",
    job: "job-1",
    own: act.own,
    sites,
    url: "https://shop.example/orders",
    expiresAt: act.expiresAt,
  };
  const open = (left?: number) => ({
    command: start.command,
    op: "open",
    url: start.url,
    sites,
    left,
  });
  const shared = {
    ...{ name: "sso", value: "x", path: "/", domain: ".shop.example" },
    ...{ secure: true, httpOnly: true },
  };
  mock.exec.mockClear();
  for (const bad of [
    { ...start, sites: undefined },
    { ...check, x: 1 },
    { ...start, url: "https://ada@shop.example/" },
    // Nothing takes a browser back that the person had: it is always another one that goes on.
    { ...start, op: "back" },
    // The person's time has an end that the supervisor knows, and is never longer.
    open(undefined),
    open(PILOT_TURN_MS + 1),
    // A cookie of any other site.
    { ...start, theirs: [{ ...shared, domain: ".other.example" }] },
    { ...act, pin: undefined },
    { ...act, seal: "a" },
    { ...check, sites: [] },
    { ...check, sites: ["https://shop.example/orders"] },
  ])
    expect((await send(bad, "run:2")).status).toBe(400);
  const end = { command: "freefall_pilot", op: "end", job: "job-1" };
  // On the bot's own computer, where an earlier version of the server sends a job, none of it runs.
  for (const [body, uncertain] of [
    [check, false],
    [act, true],
    [start, true],
    [open(PILOT_TURN_MS), true],
    [end, true],
  ] as const)
    expect(await (await send(body, "run:2")).json()).toMatchObject({ ok: false, uncertain });
  expect(mock.exec).not.toHaveBeenCalled();

  vi.stubEnv("HOSTNAME", "");
  const labels = {
    ...identity.Config.Labels,
    "secondfire.pilot": "bot boot",
    "secondfire.pilotOwner": computerNetworkOwnerFor(dataDir, undefined),
    "secondfire.pilotJob": "job-1",
  };
  mock.inspect.mockResolvedValue({ Config: { Labels: labels }, State: { StartedAt: "boot" } });
  const remove = vi.fn(async () => {
    mock.inspect.mockRejectedValue(Object.assign(new Error("gone"), { statusCode: 404 }));
  });
  Object.assign(mock, { remove });
  for (const [body, uncertain] of [
    [check, false],
    [act, true],
    [{ ...start, theirs: [shared] }, true],
    [open(PILOT_TURN_MS), true],
  ] as const) {
    mock.exec.mockRejectedValueOnce(new Error("interrupted"));
    expect(await (await send(body, "run:2")).json()).toMatchObject({ stopped: true, uncertain });
  }
  expect(mock.exec).toHaveBeenCalledTimes(3);

  // The screen may be somebody else's by the time a job is over, and its pages still have to be closed.
  expect((await send(check, "")).status).toBe(400);
  expect(await (await send(end, "")).json()).toMatchObject({ ok: true });
  expect(JSON.parse(mock.stdin.at(-1)!)).toEqual(end);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(await (await send(end, "")).json()).toMatchObject({ stopped: true, uncertain: true });
  vi.unstubAllEnvs();
}
