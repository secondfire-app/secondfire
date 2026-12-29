import { refreshQueriesAfterSignal } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
import type { QueryFilters, QueryKey } from "@tanstack/react-query";
import { hashKey } from "@tanstack/react-query";
import { queryClient } from "../../lib/query/query";

/**
 * The answers to reads that began after this call. The cache alone cannot tell them: it also
 * holds what was there before, what the chats write in it, and what a read already under way
 * brings.
 */
export function followFreshReads(
  keys: readonly QueryKey[],
  { changed, failed }: { changed: () => void; failed: () => void },
) {
  const wanted = new Map(keys.map((key) => [hashKey(key), key]));
  const begun = new Set<string>();
  const answers = new Map<string, unknown>();
  const cache = queryClient.getQueryCache();

  const asking = new Set<string>();

  const read = (queryKey: QueryKey) => {
    const hash = hashKey(queryKey);
    asking.add(hash);
    void bestEffort(
      "read what the desktop app shows",
      refreshQueriesAfterSignal<QueryFilters>(queryClient, { queryKey, exact: true }),
    ).finally(() => asking.delete(hash));
  };
  /** Asks again for what has no answer, unless it is on its way. */
  const readMissing = () => {
    for (const [hash, key] of wanted)
      if (!answers.has(hash) && !asking.has(hash) && cache.get(hash)?.state.fetchStatus === "idle")
        read(key);
  };

  const stop = cache.subscribe((event) => {
    if (event.type !== "updated") return;
    const { action, query } = event;
    const hash = query.queryHash;
    if (!wanted.has(hash)) return;
    if (action.type === "fetch") begun.add(hash);
    else if (action.type === "error") {
      if (answers.delete(hash)) failed();
    } else if (action.type === "success" && !action.manual && begun.has(hash)) {
      answers.set(hash, action.data);
      // One answer says the server is back, so what failed before is asked again.
      readMissing();
      changed();
    }
  });

  return {
    /** Asks for all of it now, dropping the reads already under way. */
    readAll: () => keys.forEach(read),
    readMissing,
    get: <Data>(key: QueryKey) => answers.get(hashKey(key)) as Data | undefined,
    stop,
  };
}
