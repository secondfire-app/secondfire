import { t } from "@lingui/core/macro";
import type { MessageBlock } from "@secondfire/contracts";
import { pilotSite } from "@secondfire/contracts";
import {
  TAKEOVER_COMPUTER_DONE_STATE,
  TAKEOVER_COMPUTER_PENDING_STATE,
  TAKEOVER_COMPUTER_SKIPPED_STATE,
} from "@secondfire/core";

type Ask = Extract<MessageBlock, { kind: "ask" }>;
export type PilotTurnBlock = Ask & { pilotSignIn: NonNullable<Ask["pilotSignIn"]> };
export const isPilotTurn = (block: MessageBlock): block is PilotTurnBlock =>
  block.kind === "ask" && block.pilotSignIn !== undefined;

/** A site where the person signs in by themselves, as the card with which a bot asks for help. `note`: how it ended. */
export function pilotTurnCard({ pilotSignIn, status, answer, expired }: PilotTurnBlock) {
  const site = pilotSite(pilotSignIn.site);
  const settled =
    answer === "allow" ? TAKEOVER_COMPUTER_DONE_STATE : TAKEOVER_COMPUTER_SKIPPED_STATE;
  return {
    card: {
      kind: "computer" as const,
      state: expired
        ? t`Expired`
        : status === "answered"
          ? settled
          : TAKEOVER_COMPUTER_PENDING_STATE,
      text: t({
        message: `Sign in to ${site}, then press “I’m done”.`,
        context: "Pilot sign-in",
      }),
    },
    note: expired
      ? pilotSignIn.closed
        ? t({
            message:
              "Ten minutes went by and Pilot's browser was closed. To try again, ask the bot again.",
            context: "Pilot sign-in",
          })
        : t({
            message: "Ten minutes went by. To try again, ask the bot again.",
            context: "Pilot sign-in",
          })
      : pilotSignIn.again
        ? t({
            message: `${site} still asks to sign in. Pilot has stopped.`,
            context: "Pilot sign-in",
          })
        : undefined,
  };
}

/** Over the page, while the person has the browser to themselves. */
export function pilotTurnLine() {
  return t({
    message: "Pilot has stopped and does not read what you type",
    context: "Pilot sign-in",
  });
}

export function pilotSitesLabel() {
  return t({ message: "Sites Pilot is signed in to", context: "Pilot sign-in" });
}
