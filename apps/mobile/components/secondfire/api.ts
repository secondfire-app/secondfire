import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";
import {
  fetchAuthenticatedAccountJson,
  selectedSpaceId,
  subscribeSpaceSelection,
} from "../../lib/api/api";
import { useRosterSignals, useSpaceChanges } from "../../lib/api/roster-signals";
import { currentSessionGeneration, subscribeSessionGeneration } from "../../lib/api/session";
import { useAppForeground } from "../../lib/platform/app-foreground";
import { queryClient } from "../../lib/query/query";

type Method = "GET" | "POST" | "PUT" | "DELETE";
export type Named = { id: string; name: string };
export type Agent = Named & { color: string | null };
export type Workspace = {
  access: { manage: boolean; member: boolean };
  agents: Agent[];
  personalModels?: { enabled: boolean };
};

export function usePilotSpace() {
  return useSyncExternalStore(subscribeSpaceSelection, selectedSpaceId);
}

export async function pilotRequest<T>(
  space: string | null,
  path: string,
  method: Method = "GET",
  data?: unknown,
) {
  const { response, body } = await fetchAuthenticatedAccountJson<T | null>(
    `/api/secondfire/${path}`,
    {
      method,
      headers: {
        "content-type": "application/json",
        ...(space ? { "x-rakazo-space-id": space } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    },
    null,
  );
  if (response.status === 204) return undefined as T;
  if (!response.ok || body === null) {
    if (path === "memory" || path.startsWith("memory/")) {
      const problem = body as { code?: string; error?: string } | null;
      throw Object.assign(new Error(problem?.error ?? "Memory is temporarily unavailable."), {
        code: problem?.code,
      });
    }
    if (response.status === 403 || response.status === 404)
      throw new Error("Operazione non disponibile.");
    throw new Error("Richiesta non riuscita.");
  }
  return body;
}

export function usePilotRead<T>(space: string | null, path: string, enabled = true) {
  const session = useSyncExternalStore(subscribeSessionGeneration, currentSessionGeneration);
  return useQuery(
    {
      queryKey: ["secondfire-phone", session, space, path],
      queryFn: () => pilotRequest<T>(space, path),
      enabled,
      retry: false,
    },
    queryClient,
  );
}

export function usePilotRefresh(space: string | null, external: boolean) {
  const session = useSyncExternalStore(subscribeSessionGeneration, currentSessionGeneration);
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["secondfire-phone", session, space] }),
    [session, space],
  );
  useSpaceChanges("koalaWorkspace", refresh, !external);
  useRosterSignals(refresh, !external);
  const foreground = useAppForeground();
  useFocusEffect(
    useCallback(() => {
      if (foreground) void refresh();
    }, [foreground, refresh]),
  );
  return refresh;
}
