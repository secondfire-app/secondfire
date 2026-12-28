import { approvalModeFromPreference } from "@secondfire/core";
import { computerScopeKey } from "@secondfire/db";
import {
  isKnownSandboxKind,
  sandboxKindCapabilities,
} from "../../computers/sandbox/sandbox-kind-capabilities.js";
import type { RunContext } from "../assembly/run-context.js";
import { openForRun } from "./freefall/pilot-choice.js";

export async function isBotRoutineShell({ run, bot, computer, deps, trust }: RunContext) {
  if (run.trigger !== "routine" || !run.routineId) return false;
  const { kind, mode, stored } = computer;
  if (
    !computer.available ||
    computer.hostEnvironment ||
    !isKnownSandboxKind(kind) ||
    stored.kind !== kind ||
    bot.id !== run.botId ||
    bot.spaceId !== run.spaceId ||
    bot.computerId !== stored.id ||
    stored.spaceId !== run.spaceId ||
    stored.scope !== mode ||
    (mode !== "dedicated" && mode !== "team") ||
    (mode === "dedicated" && stored.homeKey !== run.botId) ||
    stored.scopeKey !==
      computerScopeKey({ mode, spaceId: run.spaceId, userId: stored.userId, botId: run.botId })
  )
    return false;
  const capabilities = sandboxKindCapabilities(kind);
  if (capabilities.nativeShell || capabilities.runsOnUserMachine || capabilities.unavailable)
    return false;

  const preference = await trust.loadAutoReviewPreference();
  if (
    preference.awayMode === "ask" ||
    approvalModeFromPreference(preference) !==
      approvalModeFromPreference(preference, { direct: false })
  )
    return false;

  // Dispatch uses this same memoized reference. Check it before copying any turn files.
  const target = await openForRun(deps, run, computer.lazy);
  return target.kind === kind && target.botId === stored.homeKey;
}
