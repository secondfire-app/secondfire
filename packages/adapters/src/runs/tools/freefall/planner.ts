import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { pilotTurn } from "@rakazo/secondfire/runtime";
import {
  LOCAL_PROVIDER_ID,
  localModelIds,
  localModelsApiKey,
} from "../../../runtime/pi/models/pi-local-provider-id.js";
import type { RunContext } from "../../assembly/run-context.js";
import { pilotSession } from "./pilot-choice.js";

export type Planner = {
  lines: AsyncIterable<string>;
  send: (value: unknown) => void;
  close: () => void;
};

type Connection = { endpoint: string; model: string; token?: string };

/**
 * The model driving this turn. The connection to it closes with `signal`, and `fail` runs before
 * Freefall can act on a call that went wrong.
 */
export async function freefallModel(
  ctx: RunContext,
  signal: AbortSignal,
  fail: () => void,
): Promise<Connection | undefined> {
  const turn = pilotTurn();
  if (!turn || turn.model().provider === LOCAL_PROVIDER_ID) {
    const local = await visionConnection(ctx);
    if (local || !turn) return local;
  }
  // Imported here: the run context reaches this file through the approval gate.
  const [{ openModelBridge }, { addRunSecrets }] = await Promise.all([
    import("./model-bridge.js"),
    import("../../assembly/run-context.js"),
  ]);
  const bridge = await openModelBridge(turn, await pilotSession(ctx), signal, fail);
  if (bridge) addRunSecrets(ctx, [bridge.token]);
  return bridge;
}

// A keyless local model needs no bridge: Freefall may call its endpoint directly.
async function visionConnection(ctx: RunContext) {
  if (!ctx.computer.modelSeesImages || localModelsApiKey()) return;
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
  return { endpoint: localBaseUrl(), model: modelId };
}

export function planner(
  signal: AbortSignal,
  config: ({ order: number[]; labels: string[] } | { screen: true }) &
    Connection & { task: string },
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
