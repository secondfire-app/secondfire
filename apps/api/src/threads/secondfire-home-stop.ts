import { stopThreadRuns } from "@secondfire/adapters";
import type { RouterContext } from "../routes/context.js";
import { resolveThreadTarget } from "./thread-target.js";

/** Only stop the run shown on Home. A newer run may already be using the same chat. */
export function homeStop({ deps, authed }: RouterContext) {
  return authed.threads.stopRun.handler(async ({ context: { actor }, input }) => {
    const target = await resolveThreadTarget(deps.prisma, actor, input);
    const pilotStop = await stopThreadRuns(
      deps,
      actor,
      target,
      { runId: input.runId },
      input.stopId,
    );
    return { ok: true as const, ...(pilotStop && { pilotStop }) };
  });
}
