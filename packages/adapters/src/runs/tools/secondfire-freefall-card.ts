import type { FreefallPlan, MessageBlock } from "@secondfire/contracts";
import { freefallPlanDetail, freefallPlanTitle, PilotPlanSchema } from "@secondfire/contracts";
import { describeFreefallAction } from "@secondfire/core";

export type FreefallCard = {
  site?: string;
  temporaryTarget?: string;
  engine?: FreefallPlan;
  /** When a card of a Pilot job stops being worth an answer. */
  expiresAt?: number;
};

/** Builds the chat ask block for a Freefall bot computer proposal without truncating detail. */
export function buildFreefallProposalAskBlock(
  effectId: string,
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[],
  elementLabels?: ReadonlyMap<string, string>,
  allowAlways = false,
  card?: FreefallCard,
): Extract<MessageBlock, { kind: "ask" }> {
  const described = describeFreefallAction(toolName, args, secrets, { elementLabels });
  const turn = toolName === "pilot_work" && PilotPlanSchema.safeParse(args.pilot).data?.signIn;
  if (toolName === "browser_act" && card?.engine) {
    const { login } = card.engine;
    described.title = freefallPlanTitle(card.engine);
    if (login) allowAlways = false;
    described.detail = freefallPlanDetail(card.engine);
    described.detailFormat = "text";
  } else if (toolName === "browser_act" && card?.site) {
    described.detail = card.site;
    described.detailFormat = "text";
  }
  return {
    kind: "ask",
    approvalEffectId: effectId,
    computerProposal: true,
    ...(card?.engine ? { engineExpiresAt: card.engine.expiresAt } : {}),
    ...(allowAlways && card?.temporaryTarget ? { temporaryTarget: card.temporaryTarget } : {}),
    ...(card?.site ? { site: card.site } : {}),
    text: described.title,
    ...(turn && { pilotSignIn: { site: turn.site } }),
    ...(described.detail
      ? {
          detail: described.detail,
          detailFormat: described.detailFormat,
        }
      : {}),
    status: "pending",
    actions: [
      { id: "allow", label: turn ? "I'm done" : "Confirm" },
      ...(allowAlways
        ? [{ id: "always", label: card?.site ? "Always allow on this site" : "Always allow" }]
        : []),
      { id: "deny", label: turn ? "Skip" : "Stop" },
    ],
  };
}
