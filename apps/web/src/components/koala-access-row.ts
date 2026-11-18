/**
 * Koala: what the agent's card needs from the access panel for its first row, «Who can use
 * it»: how to open the access view, and the value to show on the row's right. The access panel
 * (koala-access-panel.tsx) provides both; the card (pages/shell/koala-card.tsx) reads them.
 */

import { createContext, useContext } from "react";

/** Opens the access view; null where the entry is not offered today. */
export const KoalaAccessOpenContext = createContext<(() => void) | null>(null);
/** Who can use the agent, in a few words; null when there is no short answer. */
export const KoalaAccessValueContext = createContext<string | null>(null);

/**
 * The card's first row: null where the entry is not offered today (one person alone, or a
 * viewer who does not manage the agent).
 */
export function useKoalaAccessRow(): { open: () => void; value: string | null } | null {
  const open = useContext(KoalaAccessOpenContext);
  const value = useContext(KoalaAccessValueContext);
  return open ? { open, value } : null;
}
