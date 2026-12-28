import type { NativeCalendarRequest, SecondfireDesktopMacAppRequest } from "@secondfire/contracts";
import { isCalendarOperation, isReminderOperation, nativeDeviceApp } from "@secondfire/contracts";
import { serveNativeRequests } from "@secondfire/core";
import type { RpcClient } from "../query/rpc";
import { desktopBridge } from "./desktop";

/**
 * Which handler in the desktop app answers a server request. Every Mac app shares the one device
 * request, whose operation is keyed by `action`; an app picks its kind here by its actions.
 */
export function macAppRequest({
  operation,
}: NativeCalendarRequest): SecondfireDesktopMacAppRequest {
  if (isCalendarOperation(operation)) {
    if (isReminderOperation(operation)) return { kind: "reminders", operation };
    return { kind: "calendar", operation };
  }
  return { kind: nativeDeviceApp(operation), operation } as SecondfireDesktopMacAppRequest;
}

export async function serveMacApps(
  rpc: RpcClient,
  spaceId: string | null,
  botId: string,
  key: string,
  signal: AbortSignal,
  failed: () => void,
) {
  const macApps = desktopBridge()?.macApps;
  if (!macApps || signal.aborted) return;
  const current = () =>
    !signal.aborted && document.visibilityState === "visible" && document.hasFocus();
  async function cancellable<T>(id: string, work: () => Promise<T>) {
    const cancel = () => {
      void macApps!.cancel(id).catch(failed);
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return await work();
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }
  return serveNativeRequests({
    deviceKey: key,
    current,
    pending: () => rpc.threads.nativeCalendarPending({ botId, deviceKey: key }, { signal }),
    prepare: async (request) => {
      const prepared = await cancellable(request.id, () =>
        macApps.prepare({
          botId,
          id: request.id,
          runId: request.runId,
          threadId: request.threadId,
          deviceKey: key,
          spaceId,
          ...macAppRequest(request),
          remainingMs: request.remainingMs,
        }),
      );
      if ("ticket" in prepared)
        return {
          attemptId: prepared.ticket,
          perform: () => cancellable(prepared.ticket, () => macApps.perform(prepared.ticket)),
        };
      return prepared;
    },
    claim: (ids) => rpc.threads.nativeCalendarClaim(ids, { signal }),
    report: (input) => rpc.threads.nativeCalendarResult(input),
    failed,
  });
}
