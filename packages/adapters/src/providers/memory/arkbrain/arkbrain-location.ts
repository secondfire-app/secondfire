import type { AgentRunModel } from "@secondfire/adapter-kit";
import type { ModelRoleChoice } from "@secondfire/contracts";
import { modelRoleConnectionId } from "@secondfire/contracts";
import type { ModelLocation } from "../../../models/secondfire-model-location.js";

export const reservedMemoryRecallEnabled = true;

export function organizationMemoryAgentLocation(location?: ModelLocation): ModelLocation {
  return location === "local" || location === "enclave" ? location : "external";
}

export async function memoryTurnLocation(input: {
  main: () => Promise<ModelLocation>;
  backups: readonly ModelRoleChoice[];
  computer: () => Promise<{
    primary?: ModelRoleChoice | null;
    backups: readonly ModelRoleChoice[];
  }>;
  pinnedComputer?: AgentRunModel;
  location: (provider: string, modelId: string, connectionId?: string) => Promise<ModelLocation>;
  resumed: boolean;
}): Promise<ModelLocation> {
  try {
    const main = await input.main();
    if (main === "external") return main;
    const choices = [...input.backups];
    // Resumed turns keep the saved computer model even if the configured role changes.
    if (!input.resumed) {
      const { primary, backups } = await input.computer();
      const computerChoices = primary ? [primary, ...backups] : [];
      // The computer resolver can pick another connection when the role does not pin one.
      if (computerChoices.some((choice) => !modelRoleConnectionId(choice))) return "external";
      choices.push(...computerChoices);
    }
    const locations = await Promise.all(
      choices.map((choice) =>
        input.location(choice.provider, choice.modelId, modelRoleConnectionId(choice)),
      ),
    );
    const pinned = input.pinnedComputer;
    if (pinned)
      locations.push(await input.location(pinned.provider, pinned.id, pinned.connectionId));
    return locations.every((location) => location === main) ? main : "external";
  } catch {
    // An unreadable declaration cannot grant access to more sensitive memory.
    return "external";
  }
}
