import type { SemanticMemoryProvider } from "@secondfire/adapter-kit";
import type { OrganizationMemoryTurn } from "./secondfire-memory-turn.js";

/**
 * The memory connection a turn may reach. A guest never reaches it, even when the turn's model
 * location allows organization memory. A member's private chat reaches it only through
 * organization memory, which keeps private member notes apart.
 */
export function turnSemanticMemory(
  provider: SemanticMemoryProvider | null | undefined,
  turn: {
    memoryTurn?: OrganizationMemoryTurn;
    privateMemberUserId?: string | null;
    spaceInsider?: boolean;
  },
): SemanticMemoryProvider | null {
  if (turn.spaceInsider === false) return null;
  if (turn.memoryTurn) return turn.memoryTurn.hideSemanticMemory ? null : (provider ?? null);
  return turn.privateMemberUserId ? null : (provider ?? null);
}
