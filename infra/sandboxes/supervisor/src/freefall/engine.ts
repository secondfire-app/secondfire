import {
  FreefallBootCommandSchema,
  FreefallBrowserCommandSchema,
  FreefallStopCommandSchema,
  PilotPageCommandSchema,
} from "@rakazo/core";
import { runContainerCommand } from "../exec.js";
import type { supervisorApp } from "../routes.js";
import { managedScreen } from "../screens.js";
import { pilotBoot, stopPilotComputer } from "./stop-gate.js";

// Register after the supervisor's authentication and body limits. The ordinary
// browser handler may retry a stale screen, which is unsafe for a managed click.
export function registerFreefall(app: typeof supervisorApp) {
  app.post("/computers/:id/freefall", async (c) => {
    const signal = c.req.raw.signal;
    signal.throwIfAborted();
    const bot = c.req.header("x-rakazo-bot-id");
    const space = c.req.header("x-rakazo-space-id");
    const screen = c.req.header("x-rakazo-screen-id");
    const lease = c.req.header("x-rakazo-screen-lease-id");
    const request: unknown = await c.req.json();
    const id = c.req.param("id");
    // Neither needs a screen: Stop must work while the screen is busy or already gone.
    const stop = FreefallStopCommandSchema.safeParse(request);
    if (bot && space && stop.success) {
      const { boot, check, force } = stop.data;
      return c.json(await stopPilotComputer(id, bot, space, boot, check, force));
    }
    if (bot && space && FreefallBootCommandSchema.safeParse(request).success)
      return c.json(await pilotBoot(id, bot, space).catch(() => ({ ok: false })));
    const pilot = PilotPageCommandSchema.safeParse(request);
    const parsed = pilot.success ? pilot : FreefallBrowserCommandSchema.safeParse(request);
    if (!bot || !space || !screen || !lease || !parsed.success)
      return c.json({ ok: false, code: "invalid_browser_request" }, 400);

    const body = parsed.data;
    const failure = {
      ok: false,
      stopped: true,
      uncertain:
        body.command === "freefall_pilot"
          ? ["act", "open", "login", "send"].includes(body.op)
          : body.permission !== "preview",
      error: "freefall_stopped",
    };
    try {
      const { container, layout } = await managedScreen(id, bot, space, screen, lease, true, true);
      signal.throwIfAborted();
      const result = await runContainerCommand(
        container,
        ["/opt/secondfire-freefall/page-browser", "freefall"],
        {
          env: [
            `DISPLAY=${layout.display}`,
            `RAKAZO_CDP_PORT=${layout.debugPort}`,
            "RAKAZO_BROWSER_WATCH_STDIN=1",
            "RAKAZO_BROWSER_ARGS_STDIN=1",
          ],
          timeoutMs: 25_000,
          signal,
          stdin: `${JSON.stringify(body)}\n`,
        },
      );
      if (result.code !== 0 || Buffer.byteLength(result.stdout) > 512 * 1024)
        return c.json(failure);
      return c.json(JSON.parse(result.stdout));
    } catch {
      return c.json(failure);
    }
  });
}
