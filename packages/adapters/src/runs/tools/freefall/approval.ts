import { isRecord } from "@secondfire/core";
import type { RunContext } from "../../assembly/run-context.js";
import { gateToolCall as gate } from "../run-tool-gate.js";
import { personalRequest } from "./personal.js";
import type { EngineRequest } from "./secondfire-engine.js";
import { prepareEngine, trustedPlan } from "./secondfire-engine.js";
import { ENGINE_EXPIRED, ENGINE_STOPPED } from "./secondfire-engine.prompt.js";

function keepScreen(ctx: RunContext) {
  const release = ctx.state.computerUse.screenRelease;
  if (ctx.state.approval.pausePending && release) release.keepWarm = true;
}

// Bind the server proposal to the effect before the ordinary gate records it.
// A pause must keep this specific tab alive for the owner's decision.
export const gateToolCall: typeof gate = async (ctx, request, observer) => {
  if (personalRequest(ctx, request.name, request.args) === false)
    return { result: { error: ENGINE_STOPPED } };
  const prepared = await prepareEngine(ctx, request);
  if (!prepared) {
    const outcome = await gate(ctx, request, observer);
    // A job of Pilot goes on, after the yes, on the very page and start it was asked on.
    if (request.name === "pilot_work") keepScreen(ctx);
    return outcome;
  }
  if ("refusal" in prepared) return { result: prepared.refusal };
  const { engine } = prepared;
  const managed: EngineRequest = {
    ...request,
    // Use the managed card even for a vault item whose normal policy is "ask".
    ...(engine.login && { fleetSummary: undefined }),
    effectRequest: { ...request.args, freefallSite: engine.site, freefallEngine: engine },
    [trustedPlan]: engine,
  };
  const outcome = await gate(ctx, managed, observer);
  if ("result" in outcome) {
    keepScreen(ctx);
    if (isRecord(outcome.result) && outcome.result.expired === true)
      return { ...outcome, result: { error: ENGINE_EXPIRED, expired: true } };
  }
  return outcome;
};
