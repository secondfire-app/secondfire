import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { PilotGesture } from "@secondfire/contracts";
import { pilotTurn } from "@secondfire/secondfire/runtime";
import type { RunContext } from "../../assembly/run-context.js";
import { activeEngine } from "./engine-releases.js";

export type Planner = {
  lines: AsyncIterable<string>;
  send: (value: unknown) => void;
  close: () => void;
};

type Connection = {
  endpoint: string;
  model: string;
  token: string;
  approved: (action: string) => boolean | Promise<boolean>;
  calls?: () => number;
};
/** What Freefall works on: named sections, one remote screen, or a whole Pilot job. */
type Work =
  | { order: number[]; labels: string[] }
  | { screen: true }
  | { pilot: true; seconds: number };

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
  budget?: number,
): Promise<Connection | undefined> {
  const turn = pilotTurn();
  if (!turn) return;
  // Imported here: the run context reaches this file through the approval gate.
  const [{ openModelBridge }, { addRunSecrets }, { modelSession }] = await Promise.all([
    import("./model-bridge.js"),
    import("../../assembly/run-context.js"),
    import("./pilot-receivers.js"),
  ]);
  const allowed = await modelSession(ctx, turn.model());
  if (!(await allowed())) return;
  const bridge = await openModelBridge(turn, allowed, signal, fail, budget);
  if (bridge) addRunSecrets(ctx, [bridge.token]);
  return bridge;
}

/** Keys Freefall lets through without asking the model: they only move around the page. */
const UNCHECKED: ReadonlySet<string> = new Set([
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
  "tab",
  "shift+tab",
  "escape",
  "control+a",
]);
const unchecked = (gesture: PilotGesture) =>
  gesture.kind === "scroll" || (gesture.kind === "press" && UNCHECKED.has(gesture.key));

/**
 * The action a line needs the model's yes for. Moving with the keyboard needs none, nor does a
 * capture. A gesture handed to the person waits for theirs instead.
 */
function click(packet: string) {
  const { status, index, gesture, gestures, line } = JSON.parse(packet);
  if (status === "press") return `press #${index + 1}`;
  if (status === "gesture" && gestures) {
    const action = String(line).trim();
    // Giving a field the keyboard is a move to Freefall too.
    if (gestures.every(unchecked) || /^focus #\d+$/.test(action)) return;
    return action.replace(/^(click .*) left$/, "$1");
  }
  if (gesture?.kind === "click") return `click ${gesture.x} ${gesture.y}`;
}

/** Ends at the first click the model did not approve, whatever Freefall decided without it. */
async function* approvedLines(lines: AsyncIterable<string>, approved: Connection["approved"]) {
  for await (const line of lines) {
    const action = click(line);
    if (action && !(await approved(action))) return;
    yield line;
  }
}

/** A newer official release that passed its trial, when the nightly update switched to one. */
function releaseEnv(worker: string) {
  const engine = activeEngine(worker);
  return engine ? { SECONDFIRE_FREEFALL_ENGINE: engine } : {};
}

export function planner(
  signal: AbortSignal,
  { approved, calls: _calls, ...config }: Work & Connection & { task: string },
  worker = "/opt/secondfire-freefall",
): Planner {
  signal.throwIfAborted();
  const child = spawn(
    `${worker}/python/bin/python3.13`,
    ["-I", "-B", "-S", `${worker}/continuous.py`],
    {
      env: { PATH: "/usr/bin:/bin", ...releaseEnv(worker) },
      stdio: ["pipe", "pipe", "ignore"],
      timeout: "pilot" in config ? (config.seconds + 10) * 1000 : 95000,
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
