/**
 * Reads of the owner's texts and email on their Mac. Other people write that text, so the owner
 * says yes once in each chat before any of these runs.
 */
export const MAC_READ_ACTIONS = ["read_mac_messages", "search_mac_mail", "read_mac_mail"] as const;
export type MacReadAction = (typeof MAC_READ_ACTIONS)[number];

const names: ReadonlySet<string> = new Set(MAC_READ_ACTIONS);

export function isMacRead(action: string): action is MacReadAction {
  return names.has(action);
}

/** A saved approval rule about one of these reads. Rules match tool names ignoring case. */
export function isMacReadRule(rule: { matchKind: string; matchValue: string }): boolean {
  return rule.matchKind === "tool" && isMacRead(rule.matchValue.trim().toLowerCase());
}
