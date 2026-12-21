import { createHash } from "node:crypto";
import {
  FreefallBrowserCommandSchema,
  FreefallStopCommandSchema,
  FreefallStopReplySchema,
} from "@rakazo/core";
import { runContainerCommand } from "../exec.js";
import { managedContainer } from "../identity.js";
import type { supervisorApp } from "../routes.js";
import { managedScreen } from "../screens.js";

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
    if (bot && space && lease && FreefallStopCommandSchema.safeParse(request).success)
      return c.json(await stop(c.req.param("id"), bot, space, lease));
    const parsed = FreefallBrowserCommandSchema.safeParse(request);
    if (!bot || !space || !screen || !lease || !parsed.success)
      return c.json({ ok: false, code: "invalid_browser_request" }, 400);

    const body = parsed.data;
    const failure = {
      ok: false,
      stopped: true,
      uncertain: body.permission !== "preview",
      error: "freefall_stopped",
    };
    try {
      const { container, layout } = await managedScreen(
        c.req.param("id"),
        bot,
        space,
        screen,
        lease,
        true,
        true,
      );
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
            `SECONDFIRE_FREEFALL_STOP_KEY=${stopKey(lease)}`,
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

function stopKey(lease: string) {
  return createHash("sha256").update(lease).digest("hex");
}

// Stop needs no live screen: it must work while the screen is busy or already gone.
// Root writes the marker, so the bot's own user cannot remove it. As root, use absolute
// paths only and no timeout wrapper, which would resolve through the bot's PATH.
async function stop(id: string, bot: string, space: string, lease: string) {
  try {
    const { container } = await managedContainer(id, bot, space);
    const result = await runContainerCommand(
      container,
      ["/usr/bin/python3", "-I", "-B", "-S", "/opt/secondfire-freefall/stop.py", stopKey(lease)],
      { user: "0:0", workingDir: "/", env: ["LD_PRELOAD="], signal: AbortSignal.timeout(5_000) },
    );
    const reply = FreefallStopReplySchema.safeParse(JSON.parse(result.stdout));
    if (result.code === 0 && reply.success) return reply.data;
  } catch {
    // Report the missing confirmation instead.
  }
  return { ok: false };
}
