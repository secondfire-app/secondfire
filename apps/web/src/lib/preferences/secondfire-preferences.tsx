import { followStream } from "@secondfire/core";
import type {
  SecondfirePreferenceChange,
  SecondfirePreferences,
} from "@secondfire/secondfire-brand/appearance";
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import { isSecondfireRenderer } from "@secondfire/secondfire-brand/web";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { authClient } from "../auth/auth";
import { rpc, selectedSpaceId } from "../query/rpc";
import { uiAppearancePreference } from "./ui-appearance";

async function request(change?: SecondfirePreferenceChange, signal?: AbortSignal) {
  const spaceId = selectedSpaceId();
  const response = await fetch("/api/secondfire/appearance", {
    method: change ? "PUT" : "GET",
    signal,
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      ...(spaceId ? { "x-rakazo-space-id": spaceId } : {}),
    },
    body: change ? JSON.stringify(change) : undefined,
  });
  if (!response.ok) throw new Error("Aspetto non disponibile.");
  return (await response.json()) as SecondfirePreferences;
}

export function WebSecondfirePreferences({ children }: { children: ReactNode }) {
  return isSecondfireRenderer() ? <SignedInPreferences>{children}</SignedInPreferences> : children;
}

function SignedInPreferences({ children }: { children: ReactNode }) {
  const userId = authClient.useSession().data?.user.id;
  const enabled = Boolean(userId);
  const { data, error, refetch } = useQuery({
    queryKey: ["koala-appearance", userId],
    queryFn: ({ signal }) => request(undefined, signal),
    enabled,
    retry: false,
    refetchOnWindowFocus: "always",
  });
  useEffect(() => {
    if (!enabled) return;
    return followStream(
      async (signal) => {
        const stream = await rpc.notifications.subscribe(undefined, { signal });
        void refetch();
        return stream;
      },
      (frame) => {
        if (frame.type === "preferences") void refetch();
      },
    );
  }, [enabled, refetch, userId]);
  useEffect(() => {
    if (enabled && data) uiAppearancePreference.set(data.theme);
  }, [enabled, data]);
  return (
    <SecondfirePreferencesContext.Provider
      value={
        enabled
          ? {
              data,
              error,
              save: async (change) => {
                await request(change);
                await refetch();
              },
            }
          : null
      }
    >
      {children}
    </SecondfirePreferencesContext.Provider>
  );
}
