/**
 * Reads of the owner's texts and email on their Mac. Other people write that text, so the owner
 * says yes once in each chat before any of these runs.
 */
export const MAC_READ_ACTIONS = ["read_mac_messages", "search_mac_mail", "read_mac_mail"] as const;

const names: ReadonlySet<string> = new Set(MAC_READ_ACTIONS);

export function isMacRead(action: string): boolean {
  return names.has(action);
}
