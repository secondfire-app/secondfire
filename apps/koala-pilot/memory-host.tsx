import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Memory } from "./memory-page.js";
import { MemoryPage, memoryRequest } from "./memory-page.js";

export default function MemoryHost({
  spaceId,
  watch,
}: {
  spaceId: string;
  watch: (spaceId: string, refresh: () => void) => () => void;
}) {
  const read = useQuery({
    queryKey: ["koala-memoria", spaceId],
    queryFn: ({ signal }) => memoryRequest<Memory>(spaceId, "", "GET", undefined, signal),
    refetchOnWindowFocus: "always",
  });
  const refresh = read.refetch;
  useEffect(
    () =>
      watch(spaceId, () => {
        void refresh();
      }),
    [spaceId, watch, refresh],
  );
  return (
    <MemoryPage
      data={read.data}
      pending={read.isPending}
      failure={read.error?.message}
      request={(path, method, value) => memoryRequest(spaceId, path, method, value)}
      refresh={refresh}
    />
  );
}
