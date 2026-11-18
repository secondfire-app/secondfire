import { koalaUseApplyEdit, koalaUsePrepareEdit } from "./koala-use-edits.js";
import { koalaUseApplyFile, koalaUsePrepareFile } from "./koala-use-file-consent.js";
import { koalaUsePrepareMemoryEdit } from "./koala-use-memory-edit.js";
import { koalaUseApplyPromotion, koalaUsePreparePromotion } from "./koala-use-promotion.js";
import { koalaUsePreparePublication, koalaUsePublish } from "./koala-use-publication.js";
import { koalaUseApplySheet, koalaUsePrepareSheet } from "./koala-use-sheets.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";

export async function koalaUsePrepareConsent(ctx: RunContext, request: ToolRequest) {
  return (
    (await koalaUsePrepareSheet(ctx, request)) ??
    (await koalaUsePrepareFile(ctx, request)) ??
    (await koalaUsePreparePromotion(ctx, request)) ??
    (await koalaUsePrepareEdit(ctx, request)) ??
    (await koalaUsePrepareMemoryEdit(ctx, request)) ??
    koalaUsePreparePublication(ctx, request)
  );
}

export function koalaUseConsentedCall(
  ctx: RunContext,
  request: ToolRequest,
  call: ToolCall,
  execute: () => Promise<unknown>,
) {
  if (request.koalaUseConsent === "sheet") return koalaUseApplySheet(ctx, request, call, execute);
  if (request.koalaUseConsent === "file") return koalaUseApplyFile(ctx, request, call, execute);
  if (request.name === "koala_make_common") return koalaUseApplyPromotion(ctx, request, call);
  if (request.koalaUseConsent === "memory") return koalaUsePublish(ctx, request, call);
  if (request.koalaUseConsent === "edit") return koalaUseApplyEdit(ctx, request, call, execute);
  return execute();
}
