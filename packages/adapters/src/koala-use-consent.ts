import { koalaUseApplyEdit, koalaUsePrepareEdit } from "./koala-use-edits.js";
import { koalaUseApplyPromotion, koalaUsePreparePromotion } from "./koala-use-promotion.js";
import { koalaUsePreparePublication, koalaUsePublish } from "./koala-use-publication.js";
import type { RunContext } from "./run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import type { ToolRequest } from "./run-tool-request.js";

export async function koalaUsePrepareConsent(ctx: RunContext, request: ToolRequest) {
  return (
    (await koalaUsePreparePromotion(ctx, request)) ??
    (await koalaUsePrepareEdit(ctx, request)) ??
    koalaUsePreparePublication(ctx, request)
  );
}

export function koalaUseConsentedCall(
  ctx: RunContext,
  request: ToolRequest,
  call: ToolCall,
  execute: () => Promise<unknown>,
) {
  if (request.name === "koala_make_common") return koalaUseApplyPromotion(ctx, request, call);
  if (request.koalaUseConsent === "memory") return koalaUsePublish(ctx, request, call);
  if (request.koalaUseConsent === "edit") return koalaUseApplyEdit(ctx, request, call, execute);
  return execute();
}
