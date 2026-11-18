import { compactRosterStatusLabel } from "./roster-status";

/**
 * Koala: the second line of an agent's row when it has said nothing to preview. The original
 * showed the state's raw name there («waiting_input»); the list says it in words, as a compact
 * row does («Needs an answer»), and says nothing for a state it has no words for.
 */
export function koalaRosterFallback(status: string): string {
  if (status === "idle") return "";
  return compactRosterStatusLabel(status) ?? "";
}
