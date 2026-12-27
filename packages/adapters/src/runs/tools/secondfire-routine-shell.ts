import {
  isKnownSandboxKind,
  sandboxKindCapabilities,
} from "../../computers/sandbox/sandbox-kind-capabilities.js";
import type { RunContext } from "../assembly/run-context.js";
import { openForRun } from "./freefall/pilot-choice.js";

export async function isBotRoutineShell({ run, computer, deps }: RunContext) {
  const { kind } = computer;
  if (
    run.trigger !== "routine" ||
    !run.routineId ||
    !computer.available ||
    computer.stored.scope !== "dedicated" ||
    computer.stored.homeKey !== run.botId ||
    computer.hostEnvironment ||
    !isKnownSandboxKind(kind) ||
    computer.stored.kind !== kind
  )
    return false;
  const capabilities = sandboxKindCapabilities(kind);
  if (capabilities.nativeShell || capabilities.runsOnUserMachine || capabilities.unavailable)
    return false;

  // Dispatch uses this same memoized reference. Check it before copying any turn files.
  const target = await openForRun(deps, run, computer.lazy);
  return target.kind === kind && target.botId === run.botId;
}
