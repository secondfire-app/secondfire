import { refreshQueriesAfterInFlight } from "@secondfire/core";
import type { QueryClient, QueryFilters } from "@tanstack/react-query";

const READS = ["pilot.get", "pilot.chat", "pilot.history", "pilot.signIns"];

/**
 * Reads Pilot's state again after a run change. Every open chat reads it and run changes come
 * in bursts, so a read in flight finishes first.
 */
export function refreshPilotReads(client: QueryClient) {
  const filters: QueryFilters = {
    predicate: ({ queryKey: [path] }) =>
      Array.isArray(path) && READS.includes(path.slice(-2).join(".")),
  };
  return refreshQueriesAfterInFlight(client, filters);
}
