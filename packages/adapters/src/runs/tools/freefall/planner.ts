import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import {
  LOCAL_PROVIDER_ID,
  localModelIds,
  localModelsApiKey,
} from "../../../runtime/pi/models/pi-local-provider-id.js";
import type { RunContext } from "../../assembly/run-context.js";

export type Planner = {
  lines: AsyncIterable<string>;
  send: (value: unknown) => void;
  close: () => void;
};

export async function visionConnection(ctx: RunContext) {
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
  config: ({ order: number[]; labels: string[] } | { screen: true }) & {
    task: string;
    endpoint: string;
    model: string;
  },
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
