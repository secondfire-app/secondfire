export { FreefallBrowserCommandSchema } from "@rakazo/core";

export const engineFiles = [
  "secondfire-freefall/stage.py",
  "secondfire-freefall/bridge.py",
  "secondfire-freefall/input_guard.py",
  "secondfire-freefall/page_host.py",
  "secondfire-freefall/target.js",
] as const;

export function hasLease(
  command: string,
  headers: { screenId?: string; screenLeaseId?: string; botId?: string; spaceId?: string },
) {
  return (
    command !== "freefall" ||
    Boolean(headers.screenId && headers.screenLeaseId && headers.botId && headers.spaceId)
  );
}

export function canRetry(command: string) {
  return command !== "purchase_check" && command !== "freefall";
}

export function failure(permission: "once" | "grant" | "preview") {
  return {
    ok: false,
    stopped: true,
    uncertain: permission !== "preview",
    error: "freefall_stopped",
  };
}
