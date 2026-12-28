import { isRecord } from "@secondfire/core";
import type { ActionOutcome } from "./secondfire-interrupted-actions.prompt.js";

/**
 * What a stored effect says about its action. Only an answer that settles it counts: a call still
 * running when the process died, a tool that could not tell, or a batch that stopped halfway may
 * have acted, and a connector's bare error can be a lost reply to a request that went through.
 */
export function actionOutcome(
  effect: { status: string; result: unknown },
  viaConnector: boolean,
): ActionOutcome {
  const { status, result } = effect;
  if (status !== "completed" || result === null || result === undefined) return "unknown";
  if (!isRecord(result)) return "completed";
  if (
    result.uncertain ||
    result.partial === true ||
    result.code === "interrupted" ||
    // A command still running, or one that ended badly, may have done part of its work.
    result.running === true ||
    (typeof result.code === "number" && result.code !== 0)
  )
    return "unknown";
  const refused = result.isError === true || result.ok === false || result.sent === false;
  const error = result.error !== undefined && result.error !== null;
  if (!refused && !error) return "completed";
  if (typeof result.completed === "number" && result.completed > 0) return "unknown";
  return refused || !viaConnector ? "failed" : "unknown";
}
