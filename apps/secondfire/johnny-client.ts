import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

type Method = "GET" | "POST" | "PUT";
export type JohnnyWatch = (spaceId: string, refresh: () => void) => () => void;

export async function johnnyRequest<T>(
  spaceId: string,
  path: string,
  method: Method = "GET",
  value?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/secondfire/${path}`, {
    method,
    signal,
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-rakazo-space-id": spaceId },
    body: value === undefined ? undefined : JSON.stringify(value),
  });
  const result = await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(result?.error ?? "Johnny non disponibile.");
  return result;
}

export function useJohnnyRead<T>(
  spaceId: string,
  path: string,
  watch: JohnnyWatch,
  input?: unknown,
) {
  const read = useQuery({
    queryKey: ["secondfire-johnny", spaceId, path, input],
    queryFn: ({ signal }) =>
      johnnyRequest<T>(spaceId, path, input === undefined ? "GET" : "POST", input, signal),
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const { refetch } = read;
  useEffect(
    () =>
      watch(spaceId, () => {
        void refetch();
      }),
    [spaceId, watch, refetch],
  );
  return read;
}
