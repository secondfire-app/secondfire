import { deadlineSignal, withAbort } from "@secondfire/core";
import { importChunk } from "../../lib/platform/preload-recovery";
import type { SpaceQueries } from "../../lib/query/query";
import type { previewFrame } from "./preview-frame";

export type ScreenView = { url: string; expiresAt: number; frame: typeof previewFrame };

/** Only an explicit Watch reaches this read. Never ask for a boot, a control lease or a longer session. */
export async function readScreen(
  queries: SpaceQueries,
  botId: string,
  parent: AbortSignal,
): Promise<ScreenView | null> {
  const signal = deadlineSignal(15_000, parent);
  const status = await withAbort(queries.computer.status.call({ botId }, { signal }), signal);
  if (
    status.botId !== botId ||
    status.state !== "running" ||
    !status.busyBotName ||
    !status.screenAvailable ||
    status.runsOnUserMachine ||
    status.controlledByOther ||
    status.controlHolder === "user" ||
    status.pilotSignIn ||
    status.takeoverRequested ||
    (status.endsAt && Date.parse(status.endsAt) <= Date.now())
  )
    return null;
  signal.throwIfAborted();
  const { previewFrame: frame } = await withAbort(
    importChunk(() => import("../../pages/shell/computers/computer-overlay")),
    signal,
  );
  signal.throwIfAborted();
  const screen = await withAbort(
    queries.computer.screenUrl.call({ botId, viewOnly: true, preview: true }, { signal }),
    signal,
  );
  // A one-use viewer can replace another window's session. Leave it in the full computer panel.
  if (!screen.url || screen.key || screen.singleUseSignIn) return null;
  const url = frame.embeddableScreenUrl(screen.url);
  if (!url) return null;
  const { origin, pathname } = new URL(url);
  if (origin !== window.location.origin || !pathname.startsWith("/novnc/session/view/"))
    return null;
  const capability = frame.proxiedScreenCapability(pathname);
  if (capability?.policy !== "view" || !Number.isSafeInteger(capability.expiresAt)) return null;
  const expiresAt = Math.min(
    capability.expiresAt,
    status.endsAt ? Date.parse(status.endsAt) : Infinity,
  );
  return expiresAt > Date.now() ? { url, expiresAt, frame } : null;
}
