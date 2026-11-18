import type {
  KoalaCheck,
  KoalaCheckFullOutcome,
  KoalaCheckList,
  KoalaCheckSeries,
} from "@rakazo/contracts";
import { KOALA_CHECK_LIMIT_REASON } from "@rakazo/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { useSpaceRpc } from "../../lib/query/space-rpc";

/** Koala fork: the koalaChecks calls the screen uses, replaceable in tests. */
export type KoalaChecksClient = {
  list(input: { botId: string }): Promise<KoalaCheckList>;
  summary(input: { botId: string }): Promise<{ total: number; failed: boolean }>;
  draft(input: { messageId: string }): Promise<{ botId: string; situation: string | null }>;
  create(input: {
    botId: string;
    situation: string;
    expectedRule: string;
    sourceMessageId?: string;
  }): Promise<{ check: KoalaCheck; ruleSaved: boolean }>;
  update(input: {
    checkId: string;
    situation?: string;
    expectedRule?: string;
  }): Promise<{ check: KoalaCheck }>;
  remove(input: { checkId: string }): Promise<{ ok: true }>;
  run(input: { checkId: string }): Promise<{ result: KoalaCheckFullOutcome; started: boolean }>;
  runAll(input: { botId: string }): Promise<{ series: KoalaCheckSeries | null; started: boolean }>;
  stopAll(input: { botId: string }): Promise<{ dropped: number }>;
  result(input: { checkId: string }): Promise<{
    check: KoalaCheck;
    latest: KoalaCheckFullOutcome | null;
    lastVerdict: KoalaCheckFullOutcome | null;
  }>;
};

/** How often an open Checks tab rereads while a try waits or runs; never at rest. */
export const KOALA_CHECK_POLL_MS = 1_500;

export const KoalaChecksClientContext = createContext<{
  client?: KoalaChecksClient;
  pollMs?: number;
}>({});

export function useKoalaChecksClient(): KoalaChecksClient {
  const override = useContext(KoalaChecksClientContext).client;
  const rpc = useSpaceRpc();
  return override ?? (rpc.koalaChecks as unknown as KoalaChecksClient);
}

export function useKoalaChecksPollMs(): number {
  return useContext(KoalaChecksClientContext).pollMs ?? KOALA_CHECK_POLL_MS;
}

export const koalaChecksKey = (botId: string) => ["koala-checks", "list", botId] as const;
export const koalaCheckSummaryKey = (botId: string) => ["koala-checks", "summary", botId] as const;
export const koalaCheckResultKey = (checkId: string) =>
  ["koala-checks", "result", checkId] as const;

/** Something is waiting or being tried: the only time the tab rereads by itself. */
export function koalaChecksBusy(list: KoalaCheckList | undefined): boolean {
  return Boolean(list?.series || list?.checks.some((check) => check.state !== "idle"));
}

/**
 * The agent's checks. `open` is whether the Checks tab shows them: closed, nothing is fetched and
 * only what an open tab or a save already cached is returned.
 */
export function useKoalaChecks(botId: string, open: boolean) {
  const client = useKoalaChecksClient();
  const pollMs = useKoalaChecksPollMs();
  return useQuery({
    queryKey: koalaChecksKey(botId),
    queryFn: () => client.list({ botId }),
    enabled: open,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchInterval: (query) => (open && koalaChecksBusy(query.state.data) ? pollMs : false),
    refetchIntervalInBackground: false,
  });
}

/**
 * How many checks the agent has and whether one is not respected: one light read while the agent
 * panel or the form is open, never a reread on a timer.
 */
export function useKoalaCheckSummary(botId: string) {
  const client = useKoalaChecksClient();
  return useQuery({
    queryKey: koalaCheckSummaryKey(botId),
    queryFn: () => client.summary({ botId }),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
}

export function useKoalaCheckResult(checkId: string | null, revision: string) {
  const client = useKoalaChecksClient();
  return useQuery({
    queryKey: [...koalaCheckResultKey(checkId ?? ""), revision],
    queryFn: () => client.result({ checkId: checkId! }),
    enabled: Boolean(checkId),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function refreshKoalaChecks(queryClient: QueryClient, botId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: koalaChecksKey(botId) }),
    queryClient.invalidateQueries({ queryKey: koalaCheckSummaryKey(botId) }),
  ]);
}

/** The error a new check gets when its agent already has the most checks. */
export function isKoalaCheckLimit(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { data?: { reason?: unknown } }).data?.reason === KOALA_CHECK_LIMIT_REASON
  );
}
