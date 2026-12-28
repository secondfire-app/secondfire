import type { AgentRunModel, AgentRunRequest } from "@secondfire/adapter-kit";
import { ModelAccountError } from "@secondfire/adapter-kit";
import { PILOT_HELD_RUN_ERROR, parseModelFallbackFailure } from "@secondfire/core";
import { freefallAccess, holdPilotRun } from "@secondfire/db";
import type { RunContext } from "../../assembly/run-context.js";
import { consentUnreadable, modelSession } from "./pilot-receivers.js";

/**
 * Lets a Pilot run call only models of an accepted service, at the address they have as they are
 * called: a connection may be pointed elsewhere while the run works. A backup that is not accepted
 * is passed over. With Pilot off for it by now, or its consent unreadable, it calls none. Any other
 * run is left as it is. Returns, for a run that failed because no accepted model was left, how it
 * ends: as one held before it began.
 */
export async function onlyAcceptedModels(
  ctx: Pick<RunContext, "deps" | "run">,
  request: AgentRunRequest,
) {
  const { deps, run } = ctx;
  if (deps.runtime.describe().capabilities.scripted) return;
  if (!(await freefallAccess.beganWithPilot(deps.prisma, run))) return;
  let refused = false;
  const check = async (model: AgentRunModel) => {
    const accepted = modelSession(ctx, model).then((session) => session());
    if (await accepted.catch(consentUnreadable)) return;
    refused = true;
    throw new Error(PILOT_HELD_RUN_ERROR);
  };
  request.beforeModelCall = check;
  const resolve = request.resolveFallbackModel;
  if (resolve)
    request.resolveFallbackModel = async (...choice) => {
      const model = await resolve(...choice);
      await check(model);
      return model;
    };
  return async (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    // With backups, the failure lists them all once none is left.
    if (!refused || (message !== PILOT_HELD_RUN_ERROR && !parseModelFallbackFailure(message)))
      return;
    return {
      error: new ModelAccountError(PILOT_HELD_RUN_ERROR),
      // It is not a fault: a routine says it once while it waits.
      silent: await holdPilotRun(deps.prisma, run.id).catch(() => false),
    };
  };
}
