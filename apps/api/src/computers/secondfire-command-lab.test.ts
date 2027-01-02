import { FakeSandboxProvider, releaseComputerControlLease } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { ComputerStatusSchema } from "@secondfire/contracts";
import {
  addScreenProxyCapability,
  openScreenCapability,
} from "@secondfire/core/node/screen-capability";
import { releaseUserControl } from "@secondfire/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { appHandler, handle } from "../router-test-support.js";
import { withViewOnly } from "./computer-control.js";
import { toComputerStatus } from "./computer-status.js";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("KOALA_PILOT", "1");
  vi.stubEnv("KOALA_COMPUTER_LAB", "1");
  vi.stubEnv("AGENT_RUNTIME", "scripted");
  vi.stubEnv("SANDBOX_PROVIDER", "fake");
});
afterEach(() => vi.unstubAllEnvs());

it("advertises command preview for running remote team and private computers when enabled", () => {
  const status = (kind = "docker", state = "running", scope = "team") =>
    ComputerStatusSchema.parse(
      toComputerStatus("bot", {
        id: "computer",
        kind,
        state,
        scope,
        controlHolder: "none",
        homeRevision: "empty",
      }),
    );
  expect(status("docker", "running", "team").commandPreviewLab).toBe(true);
  expect(status("docker", "running", "member").commandPreviewLab).toBe(true);
  expect(status("fake", "running", "team").commandPreviewLab).toBe(true);
  expect(status("desktop").commandPreviewLab).toBeUndefined();
  expect(status("docker", "stopped").commandPreviewLab).toBeUndefined();
  for (const [key, disabled] of [
    ["KOALA_COMPUTER_LAB", undefined],
    ["KOALA_PILOT", "0"],
  ] as const) {
    const previous = process.env[key];
    vi.stubEnv(key, disabled);
    expect(status().commandPreviewLab).toBeUndefined();
    vi.stubEnv(key, previous);
  }
});

it("only serves the local code field to a control screen issued with a lease", async () => {
  const provider = new FakeSandboxProvider();
  const context = {
    botId: "bot",
    operationId: "screen",
    traceId: "test",
    spaceId: "lab",
    userId: "viewer",
    signal: new AbortController().signal,
  };
  const ref = await provider.provision({ botId: context.botId, homePath: "/lab" }, context);
  async function page(interactive: boolean, controlToken?: string) {
    const screen = await provider.connectScreen(
      ref,
      { view: "stream", interactive, controlToken },
      context,
    );
    const url = addScreenProxyCapability(
      withViewOnly(screen.url!, !interactive),
      "test",
      "https://app.example",
      {
        botId: context.botId,
        computerId: ref.id,
        botGeneration: 0,
        computerGeneration: 0,
        controlLeaseId: controlToken ?? null,
      },
    );
    const path = new URL(url).pathname;
    const opened = openScreenCapability(`${path}?manual=1&view_only=false`, "test")!;
    const response = await fetch(new URL(opened.target.path, screen.url!));
    expect(response.status).toBe(200);
    return response.text();
  }
  try {
    const preview = await page(false);
    expect(preview).not.toMatch(/<input|LUNA7|<script/);
    expect(await page(true)).toBe(preview);
    const manual = await page(true, "lease");
    expect(manual).toMatch(/<input [^>]*pattern="LUNA7"/);
    expect(manual).not.toMatch(/<form|<script|https?:\/\//);
    expect(await page(false)).toBe(preview);
    vi.stubEnv("KOALA_COMPUTER_LAB", "0");
    const original = await page(true, "lease");
    expect(original).not.toBe(preview);
    expect(original).not.toMatch(/<input|LUNA7/);
  } finally {
    provider.close();
  }
});

it("routes computer.confirmCommand using process.env when deps.env is structured", async () => {
  const actor: Actor = {
    userId: "user-1",
    spaceId: "space-1",
    email: "user@example.test",
    isDeploymentOwner: false,
  };
  const computer = {
    id: "computer-1",
    homeKey: "home-1",
    kind: "docker",
    state: "running",
    scope: "team",
    providerRef: "container-1",
    maintenanceId: null,
    userId: "user-1",
    memberBotId: null,
    controlHolder: "none",
    controlBotId: null,
    controlUserId: null,
    controlLeaseId: null,
    controlLeaseExpiresAt: null,
    spaceId: "space-1",
    homeRevision: "rev-1",
    updatedAt: new Date(),
  };
  const bot = {
    id: "bot-1",
    name: "Chief",
    spaceId: "space-1",
    userId: "user-1",
    visibility: "space",
    archivedAt: null,
    computerId: computer.id,
    computer,
    thread: { id: "thread-1" },
  };
  const act = vi.fn(async () => ({ completed: 1 }));
  const append = vi.fn(async () => undefined);
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const deps = {
    env: {
      defaultProvider: "fake",
      defaultModel: "fake-model",
      webOrigin: "http://127.0.0.1:5173",
      screenProxySecret: "fake-test-secret",
      sandboxProvider: "docker",
    },
    dataDir: "/tmp/rakazo-command-lab-test",
    prisma: {
      bot: {
        findFirst: vi.fn(async () => bot),
        findUnique: vi.fn(async () => bot),
      },
      computer: {
        findUnique: vi.fn(async () => null),
        updateMany,
      },
      computerExecutionLease: {
        findUnique: vi.fn(async () => null),
      },
      run: {
        findFirst: vi.fn(async () => null),
      },
      spaceMember: {
        findFirst: vi.fn(async () => ({ role: "owner" })),
        findUnique: vi.fn(async () => ({ role: "owner" })),
      },
    },
    sandbox: {
      describe: () => ({ id: "docker" }),
      act,
    },
    events: {
      append,
    },
    jobs: {
      enqueue: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
    },
  } as unknown as RouterDeps;

  const handler = appHandler(deps);
  const response = await handle(
    handler,
    new Request("http://127.0.0.1/rpc/computer/confirmCommand", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { botId: "bot-1", command: "scroll_down" } }),
    }),
    { prefix: "/rpc", context: { actor } },
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ json: { status: "completed" } });
  expect(act).toHaveBeenCalledTimes(3);
  expect(append).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "computer.command.confirmed",
      botId: "bot-1",
      threadId: "thread-1",
      payload: expect.objectContaining({
        computerId: "computer-1",
        command: "scroll_down",
        userId: "user-1",
        status: "completed",
        completedSteps: 3,
      }),
    }),
  );
  expect(updateMany).toHaveBeenCalledTimes(5);
});

it("fully releases an expired cmd_ command claim without provider revoke or takeover.released", async () => {
  const createEvent = vi.fn();
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const setScreenControl = vi.fn(async () => {
    throw new Error("should not call provider revoke for command claim");
  });
  const cancelJob = vi.fn(async () => undefined);
  const queryRaw = vi.fn().mockResolvedValue([]);
  const executeRaw = vi.fn(async () => 1);
  const prisma = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        $queryRaw: queryRaw,
        $executeRaw: executeRaw,
        computer: { updateMany },
        bot: { findFirst: vi.fn(async () => ({ thread: { id: "thread-1" } })) },
        event: { create: createEvent },
      }),
  } as unknown as RouterDeps["prisma"];
  const leaseId = "cmd_12345678-1234-4234-8234-1234567890ab";
  expect(leaseId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  const released = await releaseComputerControlLease(
    {
      prisma,
      sandbox: { setScreenControl } as unknown as RouterDeps["sandbox"],
      jobs: { cancel: cancelJob } as unknown as RouterDeps["jobs"],
      events: {
        releaseUserControl: (input: Parameters<typeof releaseUserControl>[1]) =>
          releaseUserControl(prisma, input),
      } as unknown as RouterDeps["events"],
    },
    {
      id: "computer-1",
      spaceId: "space-1",
      homeKey: "home-1",
      kind: "docker",
      providerRef: "container-1",
    },
    "bot-1",
    leaseId,
    {
      botId: "bot-1",
      operationId: "expire",
      traceId: "trace-1",
      spaceId: "space-1",
      userId: "user-1",
      signal: new AbortController().signal,
    },
    "expired",
  );
  expect(released).toBe(true);
  expect(setScreenControl).not.toHaveBeenCalled();
  expect(executeRaw).toHaveBeenCalledOnce();
  expect(updateMany).not.toHaveBeenCalled();
  expect(createEvent).not.toHaveBeenCalled();
  expect(cancelJob).toHaveBeenCalledOnce();
});

it("keeps screenUrl view-only, refuses input, and omits cmd_ lease from status during a command claim", async () => {
  const actor: Actor = {
    userId: "user-1",
    spaceId: "space-1",
    email: "user@example.test",
    isDeploymentOwner: false,
  };
  const leaseId = "cmd_12345678-1234-4234-8234-1234567890ab";
  const computer = {
    id: "computer-1",
    homeKey: "home-1",
    kind: "docker",
    state: "running",
    scope: "team",
    providerRef: "container-1",
    maintenanceId: null,
    userId: "user-1",
    memberBotId: null,
    controlHolder: "user",
    controlBotId: "bot-1",
    controlUserId: "user-1",
    controlLeaseId: leaseId,
    controlLeaseExpiresAt: new Date(Date.now() + 15_000),
    spaceId: "space-1",
    homeRevision: "rev-1",
    updatedAt: new Date(),
  };

  // Status never exposes the cmd_ lease or adopts interactive control.
  const status = ComputerStatusSchema.parse(
    toComputerStatus(
      "bot-1",
      computer,
      { busyBotName: null, takeoverRequested: false },
      false,
      actor.userId,
    ),
  );
  expect(status.controlLeaseId).toBeUndefined();
  expect(status.controlHolder).toBe("none");
  expect(status.controlBotId).toBeNull();

  const bot = {
    id: "bot-1",
    name: "Chief",
    spaceId: "space-1",
    userId: "user-1",
    visibility: "space",
    archivedAt: null,
    screenGeneration: 1,
    computerId: computer.id,
    computer,
    thread: { id: "thread-1" },
  };
  const connectScreen = vi.fn(async () => ({ url: "https://screen.example/vnc.html" }));
  const act = vi.fn(async () => ({ completed: 1 }));
  const sendInput = vi.fn(async () => undefined);
  const deps = {
    env: {
      defaultProvider: "fake",
      defaultModel: "fake-model",
      webOrigin: "http://127.0.0.1:5173",
      screenProxySecret: "fake-test-secret",
      sandboxProvider: "docker",
    },
    dataDir: "/tmp/rakazo-command-lab-test",
    prisma: {
      // Pilot is off for this bot, and no run has its computer.
      $queryRaw: vi.fn(async () => [{ spaceId: null }]),
      bot: {
        findFirst: vi.fn(async () => bot),
        findUnique: vi.fn(async () => bot),
      },
      computer: {
        findUnique: vi.fn(async () => null),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      computerExecutionLease: {
        findUnique: vi.fn(async () => null),
      },
      run: {
        findFirst: vi.fn(async () => null),
      },
      spaceMember: {
        findFirst: vi.fn(async () => ({ role: "owner" })),
        findUnique: vi.fn(async () => ({ role: "owner" })),
      },
    },
    sandbox: {
      describe: () => ({ id: "docker" }),
      connectScreen,
      act,
      sendInput,
    },
    events: {
      append: vi.fn(async () => undefined),
    },
    jobs: {
      enqueue: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
    },
  } as unknown as RouterDeps;

  const handler = appHandler(deps);

  // screenUrl without viewOnly stays view-only (never grants interactive screen with cmd_ token).
  const screenRes = await handle(
    handler,
    new Request("http://127.0.0.1/rpc/computer/screenUrl", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { botId: "bot-1" } }),
    }),
    { prefix: "/rpc", context: { actor } },
  );
  expect(screenRes.status).toBe(200);
  expect(connectScreen).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ interactive: false, controlToken: undefined }),
    expect.anything(),
  );

  // input route refuses the confirming user while only a cmd_ claim is held.
  const inputRes = await handle(
    handler,
    new Request("http://127.0.0.1/rpc/computer/input", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        json: { botId: "bot-1", kind: "scroll", payload: { direction: "down", amount: 3 } },
      }),
    }),
    { prefix: "/rpc", context: { actor } },
  );
  expect(inputRes.status).toBe(403);
  expect(act).not.toHaveBeenCalled();
  expect(sendInput).not.toHaveBeenCalled();

  // Neither release without a leaseId nor Take control by the confirming user can end a cmd_ claim.
  const releaseUserControlSpy = vi.fn(async () => true);
  deps.events.releaseUserControl = releaseUserControlSpy;
  deps.prisma.computer.updateMany = vi.fn(async () => ({ count: 0 })) as never;
  deps.prisma.computer.findUniqueOrThrow = vi.fn(async () => computer) as never;

  const releaseRes = await handle(
    handler,
    new Request("http://127.0.0.1/rpc/computer/release", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { botId: "bot-1" } }),
    }),
    { prefix: "/rpc", context: { actor } },
  );
  expect(releaseRes.status).toBe(200);
  expect(releaseUserControlSpy).not.toHaveBeenCalled();

  const takeoverRes = await handle(
    handler,
    new Request("http://127.0.0.1/rpc/computer/takeover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: { botId: "bot-1" } }),
    }),
    { prefix: "/rpc", context: { actor } },
  );
  expect(takeoverRes.status).toBe(409);
  expect(releaseUserControlSpy).not.toHaveBeenCalled();
});
