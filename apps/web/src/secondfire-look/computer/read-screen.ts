import { deadlineSignal, withAbort } from "@secondfire/core";
import { embeddableScreenUrl, proxiedScreenCapability } from "../../lib/computers/computer-screen";
import type { SpaceQueries } from "../../lib/query/query";

export type ScreenView = { url: string; expiresAt: number };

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
  const screen = await withAbort(
    queries.computer.screenUrl.call({ botId, viewOnly: true, preview: true }, { signal }),
    signal,
  );
  // A one-use viewer can replace another window's session. Leave it in the full computer panel.
  if (!screen.url || screen.key || screen.singleUseSignIn) return null;
  const url = embeddableScreenUrl(screen.url);
  if (!url) return null;
  const capability = proxiedScreenCapability(new URL(url).pathname);
  if (capability?.policy !== "view" || !Number.isSafeInteger(capability.expiresAt)) return null;
  const expiresAt = Math.min(
    capability.expiresAt,
    status.endsAt ? Date.parse(status.endsAt) : Infinity,
  );
  return expiresAt > Date.now() ? { url, expiresAt } : null;
}
