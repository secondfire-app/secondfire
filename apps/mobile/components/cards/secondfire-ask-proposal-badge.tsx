import { useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@secondfire/contracts";
import { typeScale } from "@secondfire/ui-tokens";
import { Text } from "react-native";
import { useMobileTokens } from "../../lib/native/native";

/** Renders the "Waiting for you" badge above a pending Freefall computer proposal card. */
export function SecondfireAskProposalBadge({
  block,
}: {
  block: Extract<MessageBlock, { kind: "ask" }>;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  if (!block.computerProposal || block.status === "answered") return null;
  return (
    <Text
      testID="computer-proposal-badge"
      style={{
        color: tokens.warning,
        ...typeScale.caption,
        fontWeight: "600",
        marginBottom: 2,
      }}
    >
      {t`Waiting for you`}
    </Text>
  );
}
