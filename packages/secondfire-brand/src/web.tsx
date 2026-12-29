import { useContext } from "react";
import { DEFAULT_SECONDFIRE_APPEARANCE } from "./secondfire-appearance.js";
import { SecondfirePreferencesContext } from "./secondfire-preferences.js";

export { SecondfireCompanyFace } from "./secondfire-company-face.js";
export { SecondfireFace } from "./secondfire-face.js";
export { secondfireStateForActivity } from "./secondfire-motion.js";

export function useSecondfireAppearance(id: string) {
  const preferences = useContext(SecondfirePreferencesContext);
  return preferences?.data?.agents[id] ?? DEFAULT_SECONDFIRE_APPEARANCE;
}

export { isSecondfireRenderer } from "./bot-colors.js";
export { Flame } from "./flame.js";
export { Portrait } from "./look/portrait.js";
export { SecondfireLogo, SecondfireMark } from "./secondfire-logo.js";
