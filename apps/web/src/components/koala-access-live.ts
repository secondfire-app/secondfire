import { useEffect, useRef } from "react";
import type { RpcClient } from "../lib/query/rpc";

/** Local memory state needs the same revocation signal as query-backed panels. */
export function useKoalaAccessMemoryRefresh(
  rpc: RpcClient,
  draftPath: string | undefined,
  refresh: (draftRevoked: boolean) => void,
) {
  const current = useRef({ rpc, draftPath, refresh });
  current.current = { rpc, draftPath, refresh };
  useEffect(() => {
    let generation = 0;
    const changed = async () => {
      const version = ++generation;
      const before = current.current;
      let revoked = false;
      if (before.draftPath) {
        try {
          await before.rpc.memorySheets.read({ path: before.draftPath });
        } catch (error) {
          const code = (error as { code?: string })?.code;
          revoked = code === "FORBIDDEN" || code === "NOT_FOUND" || code === "UNAUTHORIZED";
        }
      }
      if (version === generation)
        current.current.refresh(revoked && current.current.draftPath === before.draftPath);
    };
    window.addEventListener("koala-access:changed", changed);
    return () => {
      generation++;
      window.removeEventListener("koala-access:changed", changed);
    };
  }, []);
}
