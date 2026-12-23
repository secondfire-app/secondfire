import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Memory, MemoryPageCopy } from "./memory-page.js";
import { MemoryPage, memoryRequest } from "./memory-page.js";

export default function MemoryHost({
  spaceId,
  watch,
  copy,
}: {
  spaceId: string;
  copy: MemoryPageCopy;
  watch: (spaceId: string, refresh: () => void) => () => void;
}) {
  const read = useQuery({
    queryKey: ["secondfire-memoria", spaceId],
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
      failure={copy.errorText(read.error) ?? read.error?.message}
      request={(path, method, value) => memoryRequest(spaceId, path, method, value)}
      refresh={refresh}
      copy={copy}
    />
  );
}
