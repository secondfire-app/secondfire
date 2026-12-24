import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { pilotTurn } from "@rakazo/secondfire/runtime";
import type { RunContext } from "../../assembly/run-context.js";
import { pilotSession } from "./pilot-choice.js";

export type Planner = {
  lines: AsyncIterable<string>;
  send: (value: unknown) => void;
  close: () => void;
};

type Connection = {
  endpoint: string;
  model: string;
  token: string;
  approved: (action: string) => boolean;
};

/**
 * The model driving this turn, local ones included, always through the bridge: called directly,
 * Freefall would answer a safety check that failed by itself. The connection closes with `signal`,
 * and `fail` runs before Freefall can act on a call that went wrong. No bridge opens for a run that
 * is not Pilot's, or towards a service nobody accepted as a receiver of the screen.
 */
export async function freefallModel(
  ctx: RunContext,
  signal: AbortSignal,
  fail: () => void,
): Promise<Connection | undefined> {
  const turn = pilotTurn();
  if (!turn) return;
  // Imported here: the run context reaches this file through the approval gate.
  const [{ openModelBridge }, { addRunSecrets }, { receiverKey }] = await Promise.all([
    import("./model-bridge.js"),
    import("../../assembly/run-context.js"),
    import("./pilot-receivers.js"),
  ]);
  const receiver = await receiverKey(ctx.deps, ctx.run, turn.model());
  const allowed = await pilotSession(ctx, receiver);
  if (!(await allowed())) return;
  const bridge = await openModelBridge(turn, allowed, signal, fail);
  if (bridge) addRunSecrets(ctx, [bridge.token]);
  return bridge;
}

/** The click a line asks for. Moving with the keyboard needs no check, nor does a capture. */
function click(line: string) {
  const { status, index, gesture } = JSON.parse(line);
  if (status === "press") return `press #${index + 1}`;
  if (gesture?.kind === "click") return `click ${gesture.x} ${gesture.y}`;
}

/** Ends at the first click the model did not approve, whatever Freefall decided without it. */
async function* approvedLines(lines: AsyncIterable<string>, approved: Connection["approved"]) {
  for await (const line of lines) {
    const action = click(line);
    if (action && !approved(action)) return;
    yield line;
  }
}

export function planner(
  signal: AbortSignal,
  {
    approved,
    ...config
  }: ({ order: number[]; labels: string[] } | { screen: true }) & Connection & { task: string },
  worker = "/opt/secondfire-freefall",
): Planner {
  signal.throwIfAborted();
  const child = spawn(
    `${worker}/python/bin/python3.13`,
    ["-I", "-B", "-S", `${worker}/continuous.py`],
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
    lines: approvedLines(output, approved),
    send,
    close() {
      signal.removeEventListener("abort", stop);
      output.close();
      stop();
    },
  };
}
