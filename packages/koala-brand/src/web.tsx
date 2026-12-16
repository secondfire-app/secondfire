import { useContext } from "react";
import { DEFAULT_KOALA_APPEARANCE } from "./koala-appearance.js";
import { KoalaPreferencesContext } from "./koala-preferences.js";

export { KoalaCompanyFace } from "./koala-company-face.js";
export { KoalaFace } from "./koala-face.js";
export { koalaStateForActivity } from "./koala-motion.js";

export function useKoalaAppearance(id: string) {
  const preferences = useContext(KoalaPreferencesContext);
  return preferences?.data?.agents[id] ?? DEFAULT_KOALA_APPEARANCE;
}

export { isKoalaRenderer } from "./bot-colors.js";
export { Flame } from "./flame.js";

export { SecondfireLogo } from "./secondfire-logo.js";
