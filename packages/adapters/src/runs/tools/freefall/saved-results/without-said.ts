import { isRecord } from "@secondfire/core";

/** A result kept by a version that still saved what Freefall's model said. Those words never come out again. */
export function savedPilotResult<T>(tool: string, result: T): T {
  if (tool !== "pilot_work" || !isRecord(result)) return result;
  const kept = { ...result };
  delete kept.said;
  return kept;
}
