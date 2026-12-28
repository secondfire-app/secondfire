import type { MessageBlock } from "@secondfire/contracts";
import { pilotUnsent } from "@secondfire/i18n/secondfire-pilot-history";
import { typeScale } from "@secondfire/ui-tokens";
import { Text } from "react-native";
import { useMobileTokens } from "../../lib/native/native";

type Unsent = Extract<MessageBlock, { kind: "ask" }>["unsent"];

/** Under a card whose request did not leave: why, and what the person can do. */
export function PilotUnsent({ unsent }: { unsent: Unsent }) {
  const { mutedForeground } = useMobileTokens();
  return unsent ? (
    <Text
      testID="pilot-unsent"
      style={{ ...typeScale.secondary, color: mutedForeground, maxWidth: 576 }}
    >
      {pilotUnsent(unsent)}
    </Text>
  ) : null;
}
