import { useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { lazy, Suspense } from "react";

const IntroFlames = lazy(async () => ({
  default: (await import("../bots/secondfire-flames")).IntroFlames,
}));

export function SignupArtwork({ children }: { children: ReactNode }) {
  const { step } = useLocalSearchParams<{ step?: string }>();
  if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1")
    return children;
  return (
    <Suspense fallback={children}>
      <IntroFlames step={step === "routines" || step === "models" ? step : "team"} />
    </Suspense>
  );
}
