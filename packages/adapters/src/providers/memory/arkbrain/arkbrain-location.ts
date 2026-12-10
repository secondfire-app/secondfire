import type { AgentRunModel } from "@rakazo/adapter-kit";
import type { ModelRoleChoice } from "@rakazo/contracts";
import { modelRoleConnectionId } from "@rakazo/contracts";
import type { ModelLocation } from "../../../models/koala-model-location.js";

// Step 4 must mark turns that read level 3 as Reserved before those turns can use local keys.
export const reservedMemoryRecallEnabled = false;

export function organizationMemoryAgentLocation(location?: ModelLocation): ModelLocation {
  return reservedMemoryRecallEnabled ? (location ?? "external") : "external";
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
  if (input.resumed) return "external";
  try {
    const main = await input.main();
    if (main === "external") return main;
    const { primary, backups } = await input.computer();
    const computerChoices = primary ? [primary, ...backups] : [];
    // The computer resolver can pick another connection when the role does not pin one.
    if (computerChoices.some((choice) => !modelRoleConnectionId(choice))) return "external";
    const choices = [...input.backups, ...computerChoices];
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
