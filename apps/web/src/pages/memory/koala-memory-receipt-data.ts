import type { MemoryReceipt } from "@rakazo/contracts";
import { useEffect, useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import type { MemoryReceiptContext } from "./koala-memory-receipt-view";

/** A sheet open or successful save refreshes history; there is no polling. */
export function useMemoryReceipts(rpc: RpcClient, path: string | null, revision: number) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{
    path: string | null;
    receipts: MemoryReceipt[];
    error: boolean;
    loaded: boolean;
  }>({ path: null, receipts: [], error: false, loaded: false });
  useEffect(() => {
    let cancelled = false;
    setState({ path, receipts: [], error: false, loaded: false });
    if (path)
      void Promise.resolve()
        .then(() => rpc.memoryReceipts.list({ path }))
        .then(({ receipts }) => {
          if (!cancelled) setState({ path, receipts, error: false, loaded: true });
        })
        .catch(() => {
          if (!cancelled) setState({ path, receipts: [], error: true, loaded: true });
        });
    return () => {
      cancelled = true;
    };
  }, [rpc, path, revision, retry]);
  return {
    receipts: state.path === path ? state.receipts : [],
    error: state.error,
    loaded: state.path === path && state.loaded,
    retry: () => setRetry((value) => value + 1),
  };
}

/** Reuse the shell roster for avatars and links, without another initial request. */
export function memoryReceiptPageProps(
  rpc: RpcClient,
  roster: Pick<MemoryReceiptContext, "bots" | "groups"> & {
    archivedBots: MemoryReceiptContext["bots"];
    archivedGroups: MemoryReceiptContext["groups"];
  },
  navigate: MemoryReceiptContext["navigate"],
) {
  return {
    rpc,
    receiptContext: {
      bots: [...roster.bots, ...roster.archivedBots],
      groups: [...roster.groups, ...roster.archivedGroups],
      navigate,
    },
  };
}
