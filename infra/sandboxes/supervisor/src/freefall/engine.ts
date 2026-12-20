import { runContainerCommand } from "../exec.js";
import type { managedScreen } from "../screens.js";

export { FreefallBrowserCommandSchema } from "@rakazo/core";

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

export function browserRunner(
  executable: string,
  body: { command: string; actions?: object[] },
  signal: AbortSignal,
) {
  const json = JSON.stringify(body);
  const carriesSavedLogin =
    body.command === "act" && body.actions?.some((step) => "origin" in step && step.origin);
  return ({ container, layout }: Awaited<ReturnType<typeof managedScreen>>) =>
    runContainerCommand(
      container,
      // Arguments go over stdin: origin-bound fills carry saved logins and cards, and argv is
      // readable by any process in the computer, including the bot's own shell. Other commands
      // also keep the argv copy so a computer still on an older image keeps working until it is
      // replaced.
      [
        executable,
        body.command,
        ...(carriesSavedLogin || body.command === "freefall" ? [] : [json]),
      ],
      {
        env: [
          `DISPLAY=${layout.display}`,
          `RAKAZO_CDP_PORT=${layout.debugPort}`,
          // inherit the configured home and image PATH.
          "RAKAZO_BROWSER_WATCH_STDIN=1",
          "RAKAZO_BROWSER_ARGS_STDIN=1",
          ...(process.env.RAKAZO_BROWSER_UPLOAD_MAX_BYTES !== undefined
            ? [`RAKAZO_BROWSER_UPLOAD_MAX_BYTES=${process.env.RAKAZO_BROWSER_UPLOAD_MAX_BYTES}`]
            : []),
        ],
        timeoutMs: 25_000,
        signal,
        stdin: `${json}\n`,
      },
    );
}
