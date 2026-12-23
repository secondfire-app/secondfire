import type { MobileMe } from "../api/mobile-types";

export function canCreateSkills(me: Pick<MobileMe, "canCreateSkills"> | undefined) {
  return (
    me?.canCreateSkills ??
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1"
  );
}
