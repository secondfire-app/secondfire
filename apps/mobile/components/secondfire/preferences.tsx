import type { SecondfirePreferences } from "@secondfire/secondfire-brand/appearance";
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import type { ReactNode } from "react";
import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import { useRosterSignals, useSpaceChanges } from "../../lib/api/roster-signals";
import {
  currentSessionGeneration,
  loadSessionToken,
  subscribeSessionGeneration,
} from "../../lib/api/session";
import type { AppearancePreference } from "../../lib/appearance/appearance";
import { setAppearancePreference } from "../../lib/appearance/appearance";
import { pilotRequest, usePilotRead, usePilotSpace } from "./api";
import { usePilotAction } from "./controls";
import { PhoneLookProvider } from "./look/preference";

export function useSaveTheme() {
  const account = useContext(SecondfirePreferencesContext);
  const action = usePilotAction(() => "Impossibile salvare il tema.");
  const pixel =
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1";
  return {
    disabled: action.pending || (pixel && !account),
    save: (theme: AppearancePreference) => {
      if (!pixel) return setAppearancePreference(theme);
      if (account) return action.run(() => account.save({ theme }));
    },
  };
}

export function MobileSecondfirePreferences({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribeSessionGeneration, currentSessionGeneration);
  const [signedIn, setSignedIn] = useState<number>();
  const space = usePilotSpace();
  useEffect(() => {
    if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1")
      return;
    let active = true;
    void loadSessionToken().then(
      (token) => {
        if (active) setSignedIn(token ? session : undefined);
      },
      () => {
        if (active) setSignedIn(undefined);
      },
    );
    return () => {
      active = false;
    };
  }, [session]);
  const enabled = signedIn === session;
  const { data, error, refetch } = usePilotRead<SecondfirePreferences>(null, "appearance", enabled);
  useSpaceChanges("preferences", refetch, enabled);
  useRosterSignals(refetch, enabled);
  useEffect(() => {
    if (enabled && data) void setAppearancePreference(data.theme);
  }, [data, enabled]);
  return (
    <SecondfirePreferencesContext.Provider
      value={
        enabled
          ? {
              data,
              error,
              save: async (change) => {
                await pilotRequest<SecondfirePreferences>(space, "appearance", "PUT", change);
                await refetch();
              },
            }
          : null
      }
    >
      <PhoneLookProvider signedIn={enabled}>{children}</PhoneLookProvider>
    </SecondfirePreferencesContext.Provider>
  );
}
