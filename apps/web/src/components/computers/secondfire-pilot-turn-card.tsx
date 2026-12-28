import type { PilotTurnBlock } from "@secondfire/i18n/secondfire-pilot-turn";
import { pilotTurnCard } from "@secondfire/i18n/secondfire-pilot-turn";
import type { ComponentProps } from "react";
import { ComputerCard } from "./ComputerCard";

/** Asks the person to sign in on a site by themselves, with the card and the answers of any request for help. */
export function PilotTurnCard({
  block,
  ...card
}: { block: PilotTurnBlock } & Omit<ComponentProps<typeof ComputerCard>, "block" | "still">) {
  const turn = pilotTurnCard(block);
  return (
    <>
      <ComputerCard {...card} block={turn.card} still={false} />
      {turn.note ? (
        <p
          data-testid="pilot-turn-note"
          className="mt-1 max-w-lg text-body-sm text-muted-foreground"
        >
          {turn.note}
        </p>
      ) : null}
    </>
  );
}
