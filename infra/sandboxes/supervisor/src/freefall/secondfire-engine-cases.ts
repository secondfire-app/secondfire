import { Duplex, PassThrough, Writable } from "node:stream";
import { resolveSupervisorToken } from "@rakazo/core/node/secrets-guard";
import { deferred } from "@rakazo/core/test-async";
import type { Mock } from "vitest";
import { expect, vi } from "vitest";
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
  expect(command.slice(-2)).toEqual(["/opt/secondfire-freefall/page-browser", "freefall-gated"]);
  // The helper reads stdin itself: each click's go arrives there.
  expect(mock.exec.mock.calls.at(-1)?.[0].Env).not.toContain("RAKAZO_BROWSER_WATCH_STDIN=1");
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
  expect(mock.exec.mock.calls[0]?.[0].Cmd).toContain("freefall-gated");
}

type Docker = { exec: Mock; inspect: Mock; stdin: string[] };
const PAGE = "/opt/secondfire-freefall/page-browser";

function frame(text: string, stream: 1 | 2) {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = stream;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

/** Commands the test drives: it writes their output and reads what the supervisor sends in. */
function commands(mock: Docker) {
  const queue: Array<{ match: string; exec: object }> = [];
  const base = mock.exec.getMockImplementation();
  mock.exec.mockImplementation(async (options: { Cmd: string[] }) => {
    const index = queue.findIndex((item) => options.Cmd.some((part) => part.includes(item.match)));
    if (index < 0) return base?.(options);
    return queue.splice(index, 1)[0]!.exec;
  });
  return (match: string) => {
    const output = new PassThrough();
    const input: string[] = [];
    const process = { running: false, started: false };
    const stream = Duplex.from({
      readable: output,
      writable: new Writable({
        write(chunk, _encoding, callback) {
          input.push(String(chunk));
          callback();
        },
      }),
    });
    queue.push({
      match,
      exec: {
        start: async () => {
          process.started = true;
          return stream;
        },
        inspect: async () => ({ ExitCode: 0, Running: process.running }),
      },
    });
    return {
      input,
      stream,
      process,
      press: () => output.write(frame("\nSECONDFIRE-FREEFALL-PRESS\n", 2)),
      finish: (stdout: string) => output.end(frame(stdout, 1)),
    };
  };
}

// Stop lives in the supervisor: it refuses the run's next command, withholds the go for a
// click still waiting, and reports one already sent until it ends.
export async function verifyPilotStop(app: typeof supervisorApp, mock: Docker) {
  const identity = await mock.inspect();
  mock.inspect.mockResolvedValue({ ...identity, State: { Running: true, StartedAt: "boot" } });
  const command = commands(mock);
  const call = (
    computer: string,
    route: string,
    lease: string,
    body: object,
    extra: Record<string, string> = {},
  ) =>
    app.request(`/computers/${computer}/${route}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${resolveSupervisorToken(process.env)}`,
        "content-type": "application/json",
        "x-rakazo-bot-id": extra.bot ?? "home",
        "x-rakazo-space-id": "space",
        "x-rakazo-screen-id": "first",
        "x-rakazo-screen-lease-id": lease,
        ...extra,
      },
      body: JSON.stringify(body),
    });
  const stop = async (computer: string, lease: string, settleMs?: number, bot = "home") =>
    (await (
      await call(computer, "freefall", lease, { command: "freefall_stop", settleMs }, { bot })
    ).json()) as Record<string, unknown>;
  const click = {
    command: "freefall",
    permission: "once",
    site: "https://records.example.test",
    company: "Officina Luna",
    label: "Apri scheda D14",
    ref: "e12",
    proposal: {
      record: "D14",
      verdict: "confirm",
      fingerprint: "a".repeat(64),
      expiresAt: Date.now() + 60_000,
    },
  };

  // Stop while the helper still reviews the page: the click never gets its go.
  const waiting = command(PAGE);
  const refused = call("stop-waiting", "freefall", "waiting-run:1", click);
  await vi.waitFor(() => expect(waiting.input).toHaveLength(1));
  const first = await stop("stop-waiting", "waiting-run:1");
  expect(first).toMatchObject({ ok: true, stopped: true, started: false, pending: 0 });
  waiting.press();
  expect(await (await refused).json()).toEqual({
    ok: false,
    stopped: true,
    uncertain: false,
    error: "freefall_stopped",
  });
  expect(waiting.input).not.toContain("go\n");
  expect(waiting.stream.destroyed).toBe(true);

  // Stop during a click: reported as started, and settled only once the helper's process
  // has exited, not when its stream closed.
  const pressing = command(PAGE);
  pressing.process.running = true;
  const interrupted = call("stop-pressing", "freefall", "pressing-run:1", click);
  await vi.waitFor(() => expect(pressing.input).toHaveLength(1));
  pressing.press();
  await vi.waitFor(() => expect(pressing.input).toContain("go\n"));
  expect(await stop("stop-pressing", "pressing-run:1")).toMatchObject({ started: true });
  expect(await (await interrupted).json()).toMatchObject({ ok: false, uncertain: true });
  expect(pressing.stream.destroyed).toBe(true);
  expect(await stop("stop-pressing", "pressing-run:1", 300)).toMatchObject({ pending: 1 });
  pressing.process.running = false;
  expect(await stop("stop-pressing", "pressing-run:1", 1_000)).toEqual({
    ...first,
    started: true,
    pending: 0,
  });

  // Stop meets a request still waiting for its computer: it ends in 409 and its command never
  // starts, so it is not counted as sent.
  const act = { command: "act", actions: [{ kind: "click", ref: "e1" }] };
  for (const [route, body, marker] of [
    ["browser", act, "-page-browser"],
    ["exec", { argv: ["/bin/true"] }, "/bin/true"],
    ["actions", { actions: [{ kind: "key", key: "Return" }] }, "Return"],
  ] as const) {
    const ready = { ...(await mock.inspect()), HostConfig: { NetworkMode: "none" } };
    mock.inspect.mockResolvedValue(ready);
    const held = deferred();
    let reached = false;
    mock.inspect.mockImplementationOnce(async () => {
      reached = true;
      await held.promise;
      return ready;
    });
    mock.exec.mockClear();
    const waiting = call(`stop-held-${route}`, route, "held-run:1", body);
    await vi.waitFor(() => expect(reached).toBe(true));
    expect(await stop(`stop-held-${route}`, "held-run:1")).toMatchObject({ started: false });
    held.resolve();
    const reply = await waiting;
    expect([route, reply.status]).toEqual([route, 409]);
    expect(await reply.json()).toMatchObject({ stopped: true });
    const ran = mock.exec.mock.calls.some(([options]) => options.Cmd.join(" ").includes(marker));
    expect([route, ran]).toEqual([route, false]);
    expect(await stop(`stop-held-${route}`, "held-run:1")).toMatchObject({ started: false });
  }

  // Stop while the Docker replay prepares its command: Docker never starts it.
  const actionStep = { actions: [{ kind: "key", key: "F6" }], observe: false };
  const creating = deferred();
  const unstarted = { start: vi.fn(), inspect: async () => ({ ExitCode: 0, Running: false }) };
  let preparing = false;
  const base = mock.exec.getMockImplementation();
  mock.exec.mockImplementation(async (options: { Cmd: string[] }) => {
    if (!options.Cmd.join(" ").includes("F6")) return base?.(options);
    preparing = true;
    await creating.promise;
    return unstarted;
  });
  const replay = call("stop-replay", "actions", "replay-run:1", actionStep);
  await vi.waitFor(() => expect(preparing).toBe(true));
  // Preparing the screen already ran commands, so Stop reports work as started.
  expect(await stop("stop-replay", "replay-run:1")).toMatchObject({ stopped: true });
  creating.resolve();
  expect((await replay).status).toBe(409);
  expect(unstarted.start).not.toHaveBeenCalled();
  mock.exec.mockImplementation(base!);

  // Stop between two actions of one request: the first runs, the second never starts.
  mock.exec.mockClear();
  const firstKey = command("F7");
  const pair = call("stop-pair", "actions", "pair-run:1", {
    actions: [
      { kind: "key", key: "F7" },
      { kind: "key", key: "F8" },
    ],
    observe: false,
  });
  await vi.waitFor(() => expect(firstKey.process.started).toBe(true));
  expect(await stop("stop-pair", "pair-run:1")).toMatchObject({ started: true });
  firstKey.finish("");
  expect((await pair).status).toBe(409);
  const sent = mock.exec.mock.calls.map(([options]) => options.Cmd.join(" "));
  expect([sent.some((cmd) => cmd.includes("F7")), sent.some((cmd) => cmd.includes("F8"))]).toEqual([
    true,
    false,
  ]);

  // Every later request of the stopped run is refused before it reaches the computer.
  mock.exec.mockClear();
  for (const [route, body] of [
    ["browser", act],
    ["exec", { argv: ["/bin/true"] }],
    ["actions", { actions: [{ kind: "key", key: "Return" }] }],
    ["freefall", click],
  ] as const) {
    const reply = await call("stop-pressing", route, "pressing-run:1", body);
    expect(await reply.json()).toMatchObject({ stopped: true });
  }
  expect(mock.exec).not.toHaveBeenCalled();
  // Stop's own teardown still reaches it, and so does the next run.
  const teardown = await call(
    "stop-pressing",
    "exec",
    "pressing-run:1",
    { argv: ["/bin/true"] },
    { "x-rakazo-cancel-run-work": "1" },
  );
  expect(teardown.status).toBe(200);
  await teardown.text();
  const next = await call("stop-pressing", "browser", "next-run:2", { command: "snapshot" });
  expect(await next.json()).toMatchObject({ ok: true });

  // A command still running counts as pending until it ends, even after its caller left.
  const running = command("exec-fixture");
  const streamed = await call("stop-exec", "exec", "exec-run:1", { argv: ["exec-fixture"] });
  await streamed.body?.cancel();
  expect(await stop("stop-exec", "exec-run:1")).toMatchObject({ started: true, pending: 1 });
  const settling = stop("stop-exec", "exec-run:1", 2_000);
  running.finish("");
  expect(await settling).toMatchObject({ started: true, pending: 0 });

  // Another bot cannot stop this run, and its attempt closes nothing.
  expect(await stop("stop-foreign", "foreign-run:1", 0, "foreign-home")).toEqual({ ok: false });
  const own = await call("stop-foreign", "browser", "foreign-run:1", { command: "snapshot" });
  expect(await own.json()).toMatchObject({ ok: true });
}
