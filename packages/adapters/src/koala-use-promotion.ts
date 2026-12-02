import type { KoalaUsePromotion, KoalaUsePromotionKind } from "@rakazo/db";
import { koalaUseApprovedEdit, koalaUsePromote, koalaUseReadPromotion } from "@rakazo/db";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";

const PRIVATE_PUBLICATION_STOP =
  "Condivisione sospesa. Se hai accesso alla chat privata di origine, avvia da lì la condivisione.";

function stopPublication(request: ToolRequest, kind: string, id: string) {
  // A replay can still contain the former preview. Never persist it in this audience's effect or summary.
  request.args = { kind, id };
  request.effectRequest = request.args;
  request.heldForApproval = false;
  delete request.koalaUseConsent;
  request.fleetSummary = undefined;
  return { error: PRIVATE_PUBLICATION_STOP };
}

export async function koalaUsePreparePromotion(ctx: RunContext, request: ToolRequest) {
  if (request.name !== "koala_make_common") return undefined;
  const kind = String(request.args.kind) as KoalaUsePromotionKind;
  if (!["scratchpad", "ticket", "comment"].includes(kind))
    return { error: "Unknown saved item kind." };
  const id = String(request.args.id ?? "");
  const current = await koalaUseReadPromotion(ctx.deps.prisma, ctx.context, kind, id);
  if (!current) return stopPublication(request, kind, id);
  const replay =
    request.nextApprovedTool === request.name
      ? (request.args.koalaPromotion as KoalaUsePromotion | undefined)
      : undefined;
  if (replay && (replay.kind !== kind || replay.id !== id || replay.version !== current.version))
    return stopPublication(request, kind, id);
  const preview = current;
  request.args = { kind, id, koalaPromotion: preview };
  request.effectRequest = request.args;
  if (!current.alreadyCommon || replay) {
    request.heldForApproval = true;
    request.koalaUseConsent = "record";
    request.fleetSummary = {
      useConsent: {
        operation: "publish",
        subject: preview.parentId ? "ticket_comment" : "item",
        audience: {
          kind: "agents",
          names: preview.agents.length ? preview.agents : [ctx.bot.name],
        },
        preview: preview.lines,
      },
      title: preview.parentId
        ? "Make this ticket and comment common?"
        : "Make this saved item common?",
      lines: [
        ...(preview.agents.length ? preview.agents : [ctx.bot.name]).map(
          (name) => `Everyone who uses ${name} will see it.`,
        ),
        ...preview.lines,
      ],
      completeDetail: true,
      onceOnly: true,
    };
  }
  return undefined;
}

export async function koalaUseApplyPromotion(
  ctx: RunContext,
  request: ToolRequest,
  call: ToolCall,
) {
  const preview = request.args.koalaPromotion as KoalaUsePromotion;
  if (request.koalaUseConsent === "record") {
    if (call.bypassApproval || !call.claimedEffect || call.applied?.effect.status !== "approved")
      return call.finish({
        error: "Making this item common needs the person's approval. Nothing changed.",
      });
    return call.finish(
      await koalaUseApprovedEdit(ctx.runId, preview.kind, preview.id, preview.version, () =>
        koalaUsePromote(ctx.deps.prisma, ctx.context, preview),
      ),
    );
  }
  return call.finish(await koalaUsePromote(ctx.deps.prisma, ctx.context, preview));
}

/** All real dispatches prepare the exact item before this fallback can be reached. */
export const koalaUsePromotionTools = {
  koala_make_common: async () => ({ error: "Prepare this publication through its approval gate." }),
};
