import {
  FreefallBootCommandSchema,
  FreefallBrowserCommandSchema,
  FreefallStopCommandSchema,
  PILOT_KNOWS,
  PilotComputerCommandSchema,
  PilotFilesSchema,
  PilotPageCommandSchema,
} from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import { runContainerCommand } from "../exec.js";
import { managedContainer } from "../identity.js";
import type { supervisorApp } from "../routes.js";
import { managedScreen } from "../screens.js";
import {
  beginPilotTurn,
  dropPilotBrowser,
  endPilotBrowser,
  holdPilot,
  isPilotComputer,
  pilotEndAsked,
  pilotMayBeBeside,
  startPilotBrowser,
} from "./pilot-computer.js";
import { passPilotFiles } from "./pilot-files.js";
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
    /** Only the supervisor that has Pilot knows its jobs. Another one does nothing, not even a part, and says why. */
    const elsewhere = () =>
      holdPilot().then(
        () => undefined,
        (error) => {
          getLogger().error("Pilot is not asked here", error);
          return c.json({ ok: false, error: "pilot_elsewhere" }, 409);
        },
      );
    // Neither needs a screen: Stop must work while the screen is busy or already gone.
    const stop = FreefallStopCommandSchema.safeParse(request);
    if (bot && space && stop.success) {
      const { boot, check, force } = stop.data;
      const beside = c.req.header("x-secondfire-pilot-beside") !== undefined;
      // The Stop of a start where Pilot has nothing is everybody's.
      const refused = pilotMayBeBeside({ id, boot }, beside) && (await elsewhere());
      return refused || c.json(await stopPilotComputer(id, bot, space, boot, check, force, beside));
    }
    if (bot && space && FreefallBootCommandSchema.safeParse(request).success)
      return c.json(await pilotBoot(id, bot, space).catch(() => ({ ok: false })));
    const { data: computer } = PilotComputerCommandSchema.safeParse(request);
    if (bot && space && computer) {
      const refused = await elsewhere();
      if (refused) return refused;
      if ("off" in computer) return c.json(await dropPilotBrowser(id, bot, space, computer));
      const reply = await startPilotBrowser(id, bot, space, computer, signal);
      return c.json(
        reply.ok ? { ...reply, computer: { ...reply.computer, knows: PILOT_KNOWS } } : reply,
      );
    }
    const pilot = PilotPageCommandSchema.safeParse(request);
    const parsed = pilot.success ? pilot : FreefallBrowserCommandSchema.safeParse(request);
    // The end of a job only closes what it held. It must work also once the screen is somebody else's.
    const end = pilot.success && pilot.data.op === "end";
    if (!bot || !space || !parsed.success || !(end || (screen && lease)))
      return c.json({ ok: false, code: "invalid_browser_request" }, 400);

    const refused = pilot.success && (await elsewhere());
    if (refused) return refused;
    const body = parsed.data;
    const failure = {
      ok: false,
      stopped: true,
      uncertain:
        body.command === "freefall_pilot"
          ? ["start", "open", "act", "login", "send", "end"].includes(body.op)
          : body.permission !== "preview",
      error: "freefall_stopped",
    };
    const answer = async () => {
      const { container, layout } = end
        ? { ...(await managedContainer(id, bot, space)), layout: undefined }
        : await managedScreen(id, bot, space, screen, lease, true, true);
      signal.throwIfAborted();
      const result = await runContainerCommand(
        container,
        ["/opt/secondfire-freefall/page-browser", "freefall"],
        {
          env: [
            ...(layout ? [`DISPLAY=${layout.display}`, `RAKAZO_CDP_PORT=${layout.debugPort}`] : []),
            "RAKAZO_BROWSER_WATCH_STDIN=1",
            "RAKAZO_BROWSER_ARGS_STDIN=1",
          ],
          // The end also closes the browser, and may wait for a file.
          timeoutMs: end ? 40_000 : 25_000,
          signal,
          stdin: `${JSON.stringify(body)}\n`,
        },
      );
      if (result.code !== 0 || Buffer.byteLength(result.stdout) > 512 * 1024) return failure;
      return JSON.parse(result.stdout);
    };
    try {
      // Pilot works only in a computer of its own. Asked of any other one, as the server of an earlier version
      // does, nothing runs and nothing is turned off.
      const job = "job" in body ? body.job : undefined;
      if (pilot.success && !(await isPilotComputer(id, bot, space, job))) return c.json(failure);
      // Before it opens: should nobody hear that it did, it goes off all the same.
      if (pilot.success && pilot.data.op === "open") beginPilotTurn(id, pilot.data.left);
      if (end) pilotEndAsked(id);
      const said = await answer().catch(() => failure);
      const files = PilotFilesSchema.safeParse(said?.ended?.files);
      // Whatever becomes of its files, the computer of the job goes off.
      if (files.success)
        said.ended.files = await passPilotFiles(id, files.data).catch(() =>
          files.data.map(({ name, why }) => ({ name, why: why ?? "failed" })),
        );
      if (end) await endPilotBrowser(id);
      return c.json(said);
    } catch {
      return c.json(failure);
    }
  });
}
