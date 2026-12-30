import { isRecord } from "@secondfire/core";

/** A result kept by a version that still saved what Freefall's model said. Those words never come out again. */
export function savedPilotResult(tool: string, result: unknown) {
  if (tool !== "pilot_work" || !isRecord(result)) return result;
  const { said: _, ...rest } = result;
  return rest;
}
