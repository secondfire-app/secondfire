import type { KoalaRosterLook } from "@rakazo/contracts";
import { createContext, useContext } from "react";

const NOBODY: readonly (KoalaRosterLook & { id?: string })[] = [];
const KoalaRoster = createContext(NOBODY);

/** The looks already worn in the company, so «A sorpresa» can offer one nobody has. */
export const KoalaRosterProvider = KoalaRoster.Provider;

/** Everyone's look except the agent being edited. */
export function useKoalaRoster(exceptId?: string): readonly KoalaRosterLook[] {
  const roster = useContext(KoalaRoster);
  return exceptId ? roster.filter((bot) => bot.id !== exceptId) : roster;
}
