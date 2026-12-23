import { createContext } from "react";
import type { SecondfirePreferenceChange, SecondfirePreferences } from "./secondfire-appearance.js";

export const SecondfirePreferencesContext = createContext<{
  data?: SecondfirePreferences;
  error: Error | null;
  save: (change: SecondfirePreferenceChange) => Promise<void>;
} | null>(null);
export { useFlame } from "./use-flame.js";
