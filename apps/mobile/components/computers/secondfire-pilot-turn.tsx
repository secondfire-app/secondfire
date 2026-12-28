import { useLingui } from "@lingui/react/macro";
import type { ComputerReleaseReason } from "@secondfire/contracts";
import { pilotTurnLine } from "@secondfire/i18n/secondfire-pilot-turn";
import { typeScale } from "@secondfire/ui-tokens";
import { Alert, StyleSheet, Text, View } from "react-native";
import type { PilotChat } from "../../lib/computers/secondfire-pilot-chat";
import { usePilotChat } from "../../lib/computers/secondfire-pilot-chat";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";

const styles = StyleSheet.create({
  line: { ...typeScale.secondary, paddingHorizontal: 14, paddingBottom: 8 },
  answers: { flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  answer: { flex: 1 },
});

/** Over the page, while the person has the browser to themselves. */
export function PilotTurnLine() {
  const tokens = useMobileTokens();
  return <Text style={[styles.line, { color: tokens.mutedForeground }]}>{pilotTurnLine()}</Text>;
}

/** Ends the job and its browser. Only in the chat that has the job: another one would stop nothing. */
export function PilotTurnStop({ chat: { botId, groupId, sideThreadId } }: { chat: PilotChat }) {
  const { t } = useLingui();
  const chat = groupId ? { groupId } : { botId, sideThreadId };
  const { working, stop } = usePilotChat(chat, true, Alert.alert);
  if (!working) return null;
  return (
    <NativeActionButton
      label={t`Stop`}
      prominence="secondary"
      fill={false}
      busy={stop.pending}
      style={{ alignSelf: "center" }}
      onPress={() => stop.run()}
    />
  );
}

export function PilotTurnAnswers({
  disabled,
  onRelease,
}: {
  disabled: boolean;
  onRelease: (reason: ComputerReleaseReason) => Promise<void>;
}) {
  const { t } = useLingui();
  return (
    <View style={styles.answers}>
      <View style={styles.answer}>
        <NativeActionButton
          label={t`Skip`}
          prominence="secondary"
          fill
          disabled={disabled}
          onPress={() => void onRelease("skipped")}
        />
      </View>
      <View style={styles.answer}>
        <NativeActionButton
          label={t`I’m done`}
          prominence="primary"
          fill
          disabled={disabled}
          onPress={() => void onRelease("done")}
        />
      </View>
    </View>
  );
}
