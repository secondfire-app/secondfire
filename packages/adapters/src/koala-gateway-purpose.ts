import type { AgentRunRequest } from "@rakazo/adapter-kit";

/**
 * The purpose Koala Gateway records for a model call of a run: the caller's own purpose, else
 * reading images, else (Koala fork, Johnny, 20/11/2026) «risposta a Johnny» for the answer calls
 * of a turn Johnny's message woke, else the kind of work («answer», «subagent»).
 */
export function koalaGatewayCallPurpose(
  request: Pick<AgentRunRequest, "gatewayPurpose" | "koalaAnswerPurpose" | "usageOperationKind">,
  hasCurrentImages: boolean,
): string {
  if (request.gatewayPurpose) return request.gatewayPurpose;
  if (hasCurrentImages) return "lettura immagini";
  const kind = request.usageOperationKind ?? "answer";
  return kind === "answer" && request.koalaAnswerPurpose ? request.koalaAnswerPurpose : kind;
}
