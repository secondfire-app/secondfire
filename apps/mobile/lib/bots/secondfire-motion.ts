import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";
import { useAvatarOnScreen } from "./avatar-life";
import { createMotionPreference } from "./secondfire-reduced-motion";

const preference = createMotionPreference(() => AccessibilityInfo);

export function useSecondfireMotion() {
  const active = useAvatarOnScreen();
  const reduced = useSyncExternalStore(preference.subscribe, preference.snapshot);
  return active && reduced === false;
}
