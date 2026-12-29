import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@secondfire/contracts";
import { ALLOW_ANY_SITE_ANSWER } from "@secondfire/contracts";
import {
  approvalMenuAnswers,
  isApprovalAskBlock,
  // SECONDFIRE: reversing-marks
  reversingMarksWarning,
} from "@secondfire/core";
import { allowEverySiteLabel } from "@secondfire/i18n/approval-action";
import { routineApprovalActionLabel } from "@secondfire/i18n/routine-approval";
import { bestEffort } from "@secondfire/logging/best-effort";
import { typeScale } from "@secondfire/ui-tokens";
import { useRouter } from "expo-router";
import type { TextProps } from "react-native";
import { Alert, Text, View } from "react-native";
import { selectedSpaceId } from "../../lib/api/api";
import { errorText } from "../../lib/api/user-error";
import { plainAskTitle } from "../../lib/cards/ask-title";
import { useMobileTokens, useResolvedAppearance } from "../../lib/native/native";
import { queryClient, rpcQuery } from "../../lib/query/query";
import { NativeSymbol } from "../native/native-symbol";

const APPROVAL_SETTINGS = "approval-settings";

/** The card's answers save to the Space's own approvals when it keeps its own. */
async function openApprovalSettings(router: ReturnType<typeof useRouter>) {
  const spaceId = selectedSpaceId();
  const overrides = await bestEffort(
    "read the Space's own settings",
    queryClient.fetchQuery(rpcQuery("spaceSettings/overrides")),
  );
  router.push({
    pathname: "/approvals",
    params: spaceId && overrides?.includes("confirmations") ? { spaceId } : {},
  });
}

/**
 * An ask card's title. A pending approval has a menu beside it with a routine's Always allow,
 * every site on a fetch, and the approval settings.
 */
export function AskTitle({
  block,
  muted,
  textProps,
  marked, // SECONDFIRE: reversing-marks
  onAnswer,
}: {
  block: Extract<MessageBlock, { kind: "ask" }>;
  muted: boolean;
  textProps: TextProps;
  /** From the card as stored, as its own warning. */
  marked?: boolean; // SECONDFIRE: reversing-marks
  /** Given while the viewer can answer the card. */
  onAnswer?: (answer: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const menu =
    onAnswer &&
    block.status !== "answered" &&
    !block.instructionUpdate &&
    !block.computerProposal && // SECONDFIRE: command-lab
    isApprovalAskBlock(block);
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 4 }}>
      <Text
        {...textProps}
        style={{
          flex: 1,
          color: muted ? tokens.mutedForeground : tokens.foreground,
          ...typeScale.cardTitle,
        }}
      >
        {block.emailEnvelope
          ? t`Send email?`
          : block.instructionUpdate
            ? t`Update instructions?`
            : plainAskTitle(block.text ?? "")}
      </Text>
      {/* SECONDFIRE: reversing-marks */}
      {menu ? <ApprovalMenu block={block} marked={marked} onAnswer={onAnswer} /> : null}
    </View>
  );
}

function ApprovalMenu({
  block,
  marked, // SECONDFIRE: reversing-marks
  onAnswer,
}: {
  block: Extract<MessageBlock, { kind: "ask" }>;
  marked?: boolean; // SECONDFIRE: reversing-marks
  onAnswer: (answer: string) => Promise<void>;
}) {
  const { i18n, t } = useLingui();
  // A native menu opens away from the card, so it carries the warning itself.
  // SECONDFIRE: reversing-marks
  const warning = marked ? reversingMarksWarning(i18n.locale) : undefined;
  const router = useRouter();
  const appearance = useResolvedAppearance();
  const tokens = useMobileTokens();
  const items = [
    ...approvalMenuAnswers(block).map((id) => ({
      id,
      title:
        // SECONDFIRE: reversing-marks
        id === ALLOW_ANY_SITE_ANSWER
          ? allowEverySiteLabel()
          : (routineApprovalActionLabel(id) ?? ""),
    })),
    { id: APPROVAL_SETTINGS, title: t`Approval settings…` },
  ];
  return (
    <MenuView
      title={warning} // SECONDFIRE: reversing-marks
      actions={items}
      colorScheme={appearance}
      onPressAction={({ nativeEvent }) =>
        nativeEvent.event === APPROVAL_SETTINGS
          ? void openApprovalSettings(router)
          : onAnswer(nativeEvent.event).catch((error: unknown) =>
              Alert.alert(t`Could not submit answer`, errorText(error, t`Please try again.`)),
            )
      }
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={t`More approval options`}
        accessibilityHint={warning} // SECONDFIRE: reversing-marks
        style={{
          alignItems: "center",
          justifyContent: "center",
          minWidth: 44,
          minHeight: 44,
          marginTop: -11,
          marginEnd: -12,
        }}
      >
        <NativeSymbol
          ios="ellipsis"
          android="ellipsis-horizontal"
          size={20}
          color={tokens.foreground}
        />
      </View>
    </MenuView>
  );
}
