/**
 * Koala: the request for a yes, as the second look draws it (17/11/2026, sheet 45). The card
 * is the original's (AskCard.tsx): the fork adds who asks above the question, marks the card's
 * parts for koala-apple.css, and puts the no before the yes, as wide as the yes.
 */

import { useLingui } from "@lingui/react/macro";
import type { BotAvatarSet, KoalaAppearance, ThreadMessage } from "@rakazo/contracts";
import { isApprovalAskBlock } from "@rakazo/core";
import { BotAvatar } from "@rakazo/ui-web";

type AskBlock = Extract<ThreadMessage["blocks"][number], { kind: "ask" }>;

/** True for a request that is answered with a yes or a no (not a question with choices). */
export const koalaAskIsApproval = (block: AskBlock) =>
  isApprovalAskBlock(block) || Boolean(block.instructionUpdate);

/** Marks the frame of an ask card: only a request for a yes takes the new look. */
export function koalaAskMarks(block: AskBlock): { "data-koala-ask"?: "approval" } {
  return koalaAskIsApproval(block) ? { "data-koala-ask": "approval" } : {};
}

/**
 * The order the answers are drawn in: the no first and the yes beside it, then whatever else
 * the request offers («always allow», «edit») on a row of its own. Reading and tabbing follow
 * the same order.
 */
export function koalaAskOrder<A extends { id: string }>(actions: A[]): A[] {
  const no = actions.filter((action) => action.id === "deny");
  const yes = actions.filter((action) => action.id === "allow");
  if (!no.length || !yes.length) return actions;
  return [
    ...no,
    ...yes,
    ...actions.filter((action) => action.id !== "deny" && action.id !== "allow"),
  ];
}

/** Who asks: the agent's koala, its head leaning, and «<agent> asks for your yes». */
export function KoalaAskHead({
  block,
  botId,
  bot,
}: {
  block: AskBlock;
  botId: string | undefined;
  bot:
    | { name?: string; color: string; koalaAppearance?: KoalaAppearance; avatarSet?: BotAvatarSet }
    | undefined;
}) {
  const { t } = useLingui();
  if (!koalaAskIsApproval(block) || !bot) return null;
  const agentName = bot.name;
  return (
    <div data-koala-ask-head>
      <BotAvatar
        avatarSet={bot.avatarSet}
        koalaAppearance={bot.koalaAppearance}
        color={bot.color}
        identity={botId}
        size={44}
        className="koala-ask-koala"
      />
      <span>{agentName ? t`${agentName} asks for your yes` : t`Asks for your yes`}</span>
    </div>
  );
}
