import { compactRosterStatusLabel } from "./chat/roster-status";

/**
 * Koala: the second line of an agent's row when it has said nothing to preview. The original
 * showed the state's raw name there («waiting_input»); the list says it in words, as a compact
 * row does («Needs an answer»), and says nothing for a state it has no words for.
 */
export function koalaRosterFallback(status: string): string {
  if (status === "idle") return "";
  return compactRosterStatusLabel(status) ?? "";
}

/**
 * Koala, decision G: an agent waiting for the person («Serve una risposta», «Ha bisogno di te»)
 * says so before anything it said, so the row stands out among the others.
 */
export function koalaRosterWaiting(status: string): string | null {
  return status === "waiting_input" || status === "waiting_takeover"
    ? compactRosterStatusLabel(status)
    : null;
}
