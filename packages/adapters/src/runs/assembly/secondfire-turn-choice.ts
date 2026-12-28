import { guestRestrictedTools } from "@secondfire/secondfire/guest-tools";
import { pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";
import { pilotRunChoiceForTurn } from "@secondfire/secondfire/turn-choice";
import { ensureDynamicCatalogModel } from "../../runtime/pi/models/secondfire-dynamic-catalog.js";
import type { RunHold } from "../lifecycle/run-attempt.js";
import type { ConnectedRun, RunRecords, SavedTurn } from "./run-assembly-records.js";
import { organizationMemoryDisabledTools } from "./secondfire-memory-turn.js";

/** The company model this turn uses, when neither the turn nor the person chose another. */
export async function turnPilotChoice(
  { deps, run }: Pick<RunHold, "deps" | "run">,
  { saved, records }: { saved: SavedTurn; records: RunRecords },
  deploymentProvider: string | undefined,
) {
  await ensureDynamicCatalogModel(records.modelChoice.modelProvider, records.modelChoice.modelId);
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
  connected: Pick<ConnectedRun, "memoryTurn">;
  memoryUnavailable?: boolean;
}) {
  const disabled = guestRestrictedTools(records.bot.disabledBuiltinTools, records.spaceInsider);
  return organizationMemoryDisabledTools(
    records.nonOwnerChatRun || !pilotWorkspaceAppEnabled("collections")
      ? [...(disabled ?? []), "collections", "save_collection"]
      : disabled,
    connected,
    memoryUnavailable,
  );
}
