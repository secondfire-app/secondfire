import type { PortraitRoster } from "@secondfire/core";
import { createContext, useContext } from "react";

type PhoneChoice = { enabled: boolean; change: (enabled: boolean) => void };
export const PhoneLookChoice = createContext<PhoneChoice | null>(null);
export const PhonePortraits = createContext<PortraitRoster | null>(null);
export function usePhoneLook() {
  return useContext(PhonePortraits) !== null;
}
