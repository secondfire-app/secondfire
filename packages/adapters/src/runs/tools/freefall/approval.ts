import { isRecord } from "@rakazo/core";
import { gateToolCall as gate } from "../run-tool-gate.js";
import type { EngineRequest } from "./secondfire-engine.js";
import { prepareEngine, trustedPlan } from "./secondfire-engine.js";
import { ENGINE_EXPIRED } from "./secondfire-engine.prompt.js";

// Bind the server proposal to the effect before the ordinary gate records it.
// A pause must keep this specific tab alive for the owner's decision.
export const gateToolCall: typeof gate = async (ctx, request, observer) => {
  const prepared = await prepareEngine(ctx, request);
  if (!prepared) return gate(ctx, request, observer);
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
    const release = ctx.state.computerUse.screenRelease;
    if (ctx.state.approval.pausePending && release) release.keepWarm = true;
    if (isRecord(outcome.result) && outcome.result.expired === true)
      return { ...outcome, result: { error: ENGINE_EXPIRED, expired: true } };
  }
  return outcome;
};
