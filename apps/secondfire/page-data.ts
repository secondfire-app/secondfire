import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

export type Method = "GET" | "POST" | "PUT" | "DELETE";
type Write = { path: string; method: Method; data?: unknown };
export type Request = <T>(
  path: string,
  method?: Method,
  data?: unknown,
  signal?: AbortSignal,
) => Promise<T>;

export type Named = { id: string; name: string };
export type Agent = Named & { color: string | null };
export type Workspace = {
  access: { manage: boolean; member: boolean };
  agents: Agent[];
  personalModels?: { enabled: boolean };
  restrictedWebAlias?: boolean;
};
export type Level = "pubblico" | "privato" | "riservato";
export type NewsEntry = {
  key: string;
  publishedAt: string;
  title: string;
  summary: string;
  text: string;
  howTo?: string;
};

export function requestFor(spaceId: string): Request {
  return async (path, method = "GET", data, signal) => {
    const response = await fetch(`/api/secondfire/${path}`, {
      method,
      signal,
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-rakazo-space-id": spaceId },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    if (response.status === 204) return undefined as never;
    const body = await response.json().catch(() => undefined);
    if (!response.ok || body === undefined)
      throw new Error(body?.error || "Richiesta non riuscita.");
    return body;
  };
}

export function usePilotPage(spaceId: string) {
  const query = useQueryClient();
  const request = requestFor(spaceId);
  const refresh = useCallback(
    () => query.invalidateQueries({ queryKey: ["secondfire-pagina", spaceId] }),
    [query, spaceId],
  );
  const workspace = useQuery({
    queryKey: ["secondfire-pagina", spaceId, "workspace"],
    queryFn: ({ signal }) => request<Workspace>("workspace", "GET", undefined, signal),
    retry: false,
  });
  const save = async ({ path, method, data }: Write) => {
    const result = await request(path, method, data);
    await refresh();
    return result;
  };
  const write = useMutation({ mutationFn: save });
  return { request, workspace, save, write, refresh, spaceId };
}

export type PilotPage = ReturnType<typeof usePilotPage>;
export function usePilotRead<T>(page: PilotPage, path: string, enabled = true) {
  return useQuery({
    queryKey: ["secondfire-pagina", page.spaceId, path],
    queryFn: ({ signal }) => page.request<T>(path, "GET", undefined, signal),
    enabled,
    retry: false,
    refetchOnWindowFocus: "always",
  });
}
