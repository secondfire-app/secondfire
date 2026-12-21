import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import type { FreefallNavigation } from "@rakazo/contracts";
import { containsSecret, isRecord } from "@rakazo/core";
import { freefallAccess } from "@rakazo/db";
import {
  LOCAL_PROVIDER_ID,
  localModelIds,
  localModelsApiKey,
} from "../../../runtime/pi/models/pi-local-provider-id.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { ToolRequest } from "../run-tool-request.js";
import { rememberBrowserElementLabels } from "../secondfire-freefall-gate.js";
import { navigationClicks, navigationSnapshot } from "./computer-access.js";
import { navigationTask } from "./navigation.prompt.js";
import { binding, stopped } from "./secondfire-engine.js";

type Dispatch = (args: Record<string, unknown>, step: FreefallNavigation) => Promise<unknown>;
type Enrollment = Exclude<ReturnType<typeof freefallAccess.enrollment>, false | undefined>;

type Planner = {
  lines: AsyncIterable<string>;
  send: (value: unknown) => void;
  close: () => void;
};

export function navigationRoute(
  ctx: RunContext,
  request: ToolRequest,
  dispatch: Dispatch,
  connect = connectPlanner,
) {
  const target = freefallAccess.enrollment(ctx.run);
  if (target === false || !target?.navigation) return;
  return navigate(ctx, request, dispatch, target, target.navigation, connect);
}

async function navigate(
  ctx: RunContext,
  request: ToolRequest,
  dispatch: Dispatch,
  target: Enrollment,
  settings: NonNullable<Enrollment["navigation"]>,
  connect: typeof connectPlanner,
) {
  const { signal } = ctx.context;
  const { site, company } = target;
  if (
    !navigationClicks(request.args) ||
    request.purchase ||
    request.loginUse ||
    request.cardUse ||
    request.heldForApproval ||
    request.ignoresAllowRules ||
    ctx.state.pageUrlUncertain ||
    ctx.state.pageUrl !== site + settings.path ||
    !ctx.deps.sandbox.pageBrowser ||
    !ctx.computer.modelSeesImages ||
    localModelsApiKey() ||
    containsSecret([site, company, settings, request.args.actions], ctx.secrets)
  )
    return stopped();
  const sections: FreefallNavigation["sections"] = [];
  for (const action of request.args.actions) {
    if (!ctx.state.freefallTopLevelRefs?.has(action.ref)) return stopped();
    const label = ctx.state.pageElementLabels?.get(action.ref);
    const section = settings.sections.find((item) => item.label === label);
    if (!section || sections.some((item) => item.id === section.id)) return stopped();
    sections.push({ ...section, ref: action.ref });
  }
  const route = { session: randomUUID(), path: settings.path, sections };
  const started = performance.now();
  const times: number[] = [];
  let previous = started;
  const log = () =>
    process.stderr.write(
      `${JSON.stringify({
        category: "freefall.navigation",
        mode: settings.continuous ? "continuous" : "step",
        firstMs: times[0] ?? null,
        actionMs: times,
        totalMs: Math.round(performance.now() - started),
        completed: times.length,
      })}\n`,
    );
  try {
    const open = await connect(
      ctx,
      sections.map(({ label }) => label),
    );
    if (!open) return stopped();
    const computer = await ctx.computer.get("tool", "browser_act");
    const { ref, label } = sections[0]!;
    const anchor = { site, company, ref, label };
    const scope = await binding(ctx, computer, anchor);
    if (!scope) return stopped();
    let start = true;
    const capture = async () => {
      if (scope !== (await binding(ctx, computer, anchor))) throw new Error("Screen unavailable");
      signal.throwIfAborted();
      const result = await ctx.deps.sandbox.pageBrowser!(
        computer,
        {
          command: "freefall",
          permission: "preview",
          ...anchor,
          navigation: { ...route, ...(start && { start: true as const }) },
        },
        ctx.context,
      );
      if (
        !result.ok ||
        result.error ||
        result.uncertain ||
        result.navigationFrames?.length !== sections.length ||
        scope !== (await binding(ctx, computer, anchor))
      )
        throw new Error("Capture unavailable");
      signal.throwIfAborted();
      start = false;
      return result.navigationFrames;
    };
    const press = async (index: number) => {
      if (index !== times.length || scope !== (await binding(ctx, computer, anchor)))
        return stopped();
      const section = sections[index]!;
      if (index > 0) {
        const snapshot = await navigationSnapshot(ctx, () =>
          ctx.providers.browser.snapshot(computer, { signal }, ctx.context),
        );
        if (snapshot.loading || snapshot.error || snapshot.url !== ctx.state.pageUrl)
          return stopped();
        rememberBrowserElementLabels(ctx, snapshot);
        ctx.state.pageUrlUncertain = false;
      }
      if (ctx.state.pageElementLabels?.get(section.ref) !== section.label) return stopped();
      signal.throwIfAborted();
      const result = await dispatch(
        { actions: [{ kind: "click", ref: section.ref }] },
        { ...route, index },
      );
      if (
        !isRecord(result) ||
        result.verified !== true ||
        result.ok !== true ||
        result.completed !== 1
      )
        return result ?? stopped();
      const now = performance.now();
      times.push(Math.round(now - previous));
      previous = now;
    };
    const order = sections.map((_, i) => i + 1);
    for (const group of settings.continuous ? [order] : order.map((n) => [n])) {
      const outcome = await drive(signal, open(group), group, capture, press);
      if (outcome !== undefined) return outcome;
    }
    return { ok: true, verified: true, completed: times.length };
  } catch {
    signal.throwIfAborted();
    return stopped();
  } finally {
    log();
  }
}

async function connectPlanner(
  ctx: RunContext,
  labels: string[],
): Promise<((order: number[]) => Planner) | undefined> {
  const { localBaseUrl, localVisionModelIds } = await import(
    "../../../runtime/pi/models/pi-local-provider.js"
  );
  // The run record in memory can predate model selection or a fallback.
  const active = await ctx.deps.prisma.run.findFirst({
    where: {
      id: ctx.runId,
      spaceId: ctx.run.spaceId,
      userId: ctx.run.userId,
      botId: ctx.run.botId,
      status: "running",
      leaseOwner: ctx.workerId,
      leaseFence: ctx.fence,
      modelProvider: LOCAL_PROVIDER_ID,
    },
    select: { modelId: true },
  });
  const modelId = active?.modelId;
  if (!modelId || !localModelIds().includes(modelId) || !localVisionModelIds().has(modelId)) return;
  const endpoint = localBaseUrl();
  return (order) => {
    const task = navigationTask(order.map((n) => labels[n - 1]!));
    return planner(ctx.context.signal, { endpoint, model: modelId, order, task, labels });
  };
}

function planner(
  signal: AbortSignal,
  config: { order: number[]; labels: string[]; task: string; endpoint: string; model: string },
): Planner {
  signal.throwIfAborted();
  const child = spawn(
    "/opt/secondfire-freefall/python/bin/python3.13",
    ["-I", "-B", "-S", "/opt/secondfire-freefall/continuous.py"],
    {
      env: { PATH: "/usr/bin:/bin" },
      stdio: ["pipe", "pipe", "ignore"],
      timeout: 95000,
      killSignal: "SIGKILL",
    },
  );
  const stop = () => child.kill("SIGKILL");
  child.on("error", stop);
  child.stdin.on("error", stop);
  signal.addEventListener("abort", stop, { once: true });
  const output = createInterface({ input: child.stdout });
  const send = (value: unknown) => child.stdin.write(`${JSON.stringify(value)}\n`);
  send(config);
  return {
    lines: output,
    send,
    close() {
      signal.removeEventListener("abort", stop);
      output.close();
      stop();
    },
  };
}

async function drive(
  signal: AbortSignal,
  session: Planner,
  order: number[],
  capture: () => Promise<string[]>,
  press: (index: number) => Promise<unknown>,
) {
  const { lines, send } = session;
  let next = 0;
  try {
    for await (const line of lines) {
      signal.throwIfAborted();
      const message: unknown = JSON.parse(line);
      if (!isRecord(message)) return stopped();
      if (message.status === "finished" && next === order.length) return;
      if (message.status === "capture") send({ frames: await capture() });
      else if (
        message.status === "press" &&
        typeof message.index === "number" &&
        message.index + 1 === order[next]
      ) {
        const outcome = await press(message.index);
        if (outcome !== undefined) return outcome;
        send({ verified: true });
        next++;
      } else return stopped();
    }
    signal.throwIfAborted();
    return stopped();
  } finally {
    session.close();
  }
}
