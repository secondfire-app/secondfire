import { FreefallBrowserCommandSchema, FreefallStopCommandSchema } from "@rakazo/core";
import { parseScreenLeaseId } from "@rakazo/core/node/screen-lease";
import type Docker from "dockerode";
import { runContainerCommand } from "../exec.js";
import { managedContainer } from "../identity.js";
import type { supervisorApp } from "../routes.js";
import { managedScreen } from "../screens.js";
import { admitPilotWork, foreignExecs, stopPilotRun } from "./stop-gate.js";

/** The helper's line on stderr right before a click. It waits for "go" on stdin. */
const PRESS = "SECONDFIRE-FREEFALL-PRESS";

// Register after the supervisor's authentication and body limits. The ordinary
// browser handler may retry a stale screen, which is unsafe for a managed click.
export function registerFreefall(app: typeof supervisorApp) {
  app.post("/computers/:id/freefall", async (c) => {
    const signal = c.req.raw.signal;
    signal.throwIfAborted();
    const id = c.req.param("id");
    const bot = c.req.header("x-rakazo-bot-id");
    const space = c.req.header("x-rakazo-space-id");
    const screen = c.req.header("x-rakazo-screen-id");
    const lease = c.req.header("x-rakazo-screen-lease-id");
    const request: unknown = await c.req.json();
    const stop = FreefallStopCommandSchema.safeParse(request);
    if (bot && space && lease && stop.success) {
      // Stop needs no live screen: it must work while the screen is busy or already gone.
      try {
        const { container } = await managedContainer(id, bot, space);
        const runId = parseScreenLeaseId(lease).ownerId;
        return c.json(
          await stopPilotRun(id, runId, stop.data.settleMs, () => foreignExecs(container)),
        );
      } catch {
        // No proof, so Stop stays unconfirmed; the run is refused all the same.
        return c.json({ ok: false });
      }
    }
    const parsed = FreefallBrowserCommandSchema.safeParse(request);
    if (!bot || !space || !screen || !lease || !parsed.success)
      return c.json({ ok: false, code: "invalid_browser_request" }, 400);

    const body = parsed.data;
    const work = admitPilotWork(id, lease);
    if (!work)
      return c.json({ ok: false, stopped: true, uncertain: false, error: "freefall_stopped" });
    const interrupted = new AbortController();
    work.onStop(() => interrupted.abort());
    let pressed = false;
    // Stop's confirmation waits for the helper to exit, not just for its stream to close.
    const release = work.hold();
    let started: Docker.Exec | undefined;
    try {
      const { container, layout } = await managedScreen(id, bot, space, screen, lease, true, true);
      signal.throwIfAborted();
      let stdin: NodeJS.WritableStream | undefined;
      let line = "";
      const result = await runContainerCommand(
        container,
        ["/opt/secondfire-freefall/page-browser", "freefall-gated"],
        {
          env: [
            `DISPLAY=${layout.display}`,
            `RAKAZO_CDP_PORT=${layout.debugPort}`,
            // The helper watches stdin itself: it carries the go for each click.
            "RAKAZO_BROWSER_ARGS_STDIN=1",
          ],
          timeoutMs: 25_000,
          signal: AbortSignal.any([signal, interrupted.signal]),
          stdin: `${JSON.stringify(body)}\n`,
          onStdin: (writer) => {
            stdin = writer;
          },
          onExec: (exec) => {
            started = exec;
          },
          onOutput: ({ stream, data }) => {
            if (stream !== "stderr") return;
            const lines = (line + data).split("\n");
            line = lines.pop()?.slice(-PRESS.length) ?? "";
            for (const text of lines) {
              if (text !== PRESS) continue;
              // The last check, in the supervisor: a stopped run gets no go, and its helper ends.
              if (!work.dispatch()) return interrupted.abort();
              pressed = true;
              stdin?.write("go\n");
            }
          },
        },
      );
      if (result.code !== 0 || Buffer.byteLength(result.stdout) > 512 * 1024)
        return c.json(failure(body.permission, pressed || !interrupted.signal.aborted));
      return c.json(JSON.parse(result.stdout));
    } catch {
      return c.json(failure(body.permission, pressed || !interrupted.signal.aborted));
    } finally {
      release(started);
      work.end();
    }
  });
}

function failure(permission: string, maybePressed: boolean) {
  return {
    ok: false,
    stopped: true,
    uncertain: permission !== "preview" && maybePressed,
    error: "freefall_stopped",
  };
}
