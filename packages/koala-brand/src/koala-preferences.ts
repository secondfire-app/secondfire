import { createContext } from "react";
import type { KoalaPreferenceChange, KoalaPreferences } from "./koala-appearance.js";

export const KoalaPreferencesContext = createContext<{
  data?: KoalaPreferences;
  error: Error | null;
  save: (change: KoalaPreferenceChange) => Promise<void>;
} | null>(null);
export { useMorbide } from "./use-morbide.js";
