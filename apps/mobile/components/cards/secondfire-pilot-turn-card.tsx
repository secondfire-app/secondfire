import type { PilotTurnBlock } from "@secondfire/i18n/secondfire-pilot-turn";
import { pilotTurnCard } from "@secondfire/i18n/secondfire-pilot-turn";
import { typeScale } from "@secondfire/ui-tokens";
import type { ComponentProps } from "react";
import { Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";
import { ComputerCard } from "./ComputerCard";

/** Asks the person to sign in on a site by themselves, with the card and the answers of any request for help. */
export function PilotTurnCard({
  block,
  ...card
}: { block: PilotTurnBlock } & Omit<ComponentProps<typeof ComputerCard>, "block">) {
  const tokens = useMobileTokens();
  const turn = pilotTurnCard(block);
  return (
    <View>
      <ComputerCard {...card} block={turn.card} />
      {turn.note ? (
        <Text style={{ ...typeScale.secondary, marginTop: 4, color: tokens.mutedForeground }}>
          {turn.note}
        </Text>
      ) : null}
    </View>
  );
}
