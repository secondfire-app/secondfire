import type { ThreadSnapshot } from "@secondfire/contracts";
import type { RpcClient } from "../query/rpc.js";

export type CallTurnReceipt =
  | Awaited<ReturnType<RpcClient["threads"]["answer"]>>
  | Awaited<ReturnType<RpcClient["threads"]["send"]>>;

export type CallFeed = {
  controller: AbortController;
  load: () => Promise<ThreadSnapshot | null>;
};
