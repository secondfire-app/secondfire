import type { FreefallDesktopHandler, FreefallDesktopRequest } from "@secondfire/contracts";
import { t } from "../i18n.js";
import { openFreefallWindow } from "./window.js";

type Pairing = { userId: string | null; deviceId: string | null };

async function run(
  request: FreefallDesktopRequest,
  signal: AbortSignal,
  recipient: string,
  current: () => boolean,
) {
  if (signal.aborted || !current()) return { status: "stopped" } as const;
  return openFreefallWindow(request, signal, recipient, current);
}

export function pairedFreefall(
  origin: string,
  lifetime: AbortSignal,
  pairing: () => Pairing | undefined,
): FreefallDesktopHandler {
  return (request, signal) => {
    const current = () => {
      const bound = pairing();
      return (
        bound?.userId === request.userId &&
        bound.deviceId === request.deviceId &&
        request.deviceId !== "this-computer"
      );
    };
    return run(request, AbortSignal.any([signal, lifetime]), new URL(origin).host, current);
  };
}

// The local server authenticates this request and aborts it on loss of local consent.
export const localFreefall: FreefallDesktopHandler = (request, signal) =>
  run(request, signal, t("this computer"), () => request.deviceId === "this-computer");
