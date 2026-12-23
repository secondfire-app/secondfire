import { guestRestrictedTools } from "@rakazo/secondfire/guest-tools";
import { pilotRunChoiceForTurn } from "@rakazo/secondfire/turn-choice";
import type { RunHold } from "../lifecycle/run-attempt.js";
import { organizationMemoryDisabledTools } from "./secondfire-memory-turn.js";
import type { ConnectedRun, RunRecords, SavedTurn } from "./run-assembly-records.js";

/** The company model this turn uses, when neither the turn nor the person chose another. */
export function turnPilotChoice(
  { deps, run }: Pick<RunHold, "deps" | "run">,
  { saved, records }: { saved: SavedTurn; records: RunRecords },
  deploymentProvider: string | undefined,
) {
  return pilotRunChoiceForTurn(deps.prisma, run, records.modelChoice, {
    pinned: Boolean(saved.pinnedTurnModels),
    connected: Boolean(records.overrideCredential),
    preferred: Boolean(records.main),
    deploymentProvider,
  });
}

/** The bot's disabled tools, plus those a guest or an unavailable memory takes away. */
export function turnDisabledTools({
  records,
  connected,
  memoryUnavailable,
}: {
  records: RunRecords;
  connected: ConnectedRun;
  memoryUnavailable?: boolean;
}) {
  return organizationMemoryDisabledTools(
    guestRestrictedTools(records.bot.disabledBuiltinTools, records.spaceInsider),
    connected,
    memoryUnavailable,
  );
}
