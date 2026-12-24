import { useLingui } from "@lingui/react/macro";
import { pilotUnconfirmedText } from "@rakazo/i18n/secondfire-pilot";
import { typeScale } from "@rakazo/ui-tokens";
import { Alert, Text, View } from "react-native";
import type { PilotChat } from "../../lib/computers/secondfire-pilot-chat";
import { usePilotChat, usePilotRestart } from "../../lib/computers/secondfire-pilot-chat";
import { useMobileTokens } from "../../lib/native/native";
import { GlassSurface } from "../native/glass-surface";
import { NativeActionButton } from "../native/native-action-button";
import { ThreadErrorNotice } from "./thread-error-notice";

/** Above the message box: Pilot at work with its Stop, what Stop did, or the restart it needs. */
export function SecondfirePilotBar({ chat, focused }: { chat: PilotChat; focused: boolean }) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const { working, unconfirmed, ended, stop } = usePilotChat(chat, focused, Alert.alert);
  const restart = usePilotRestart(Alert.alert);
  const text = working ? t`Pilot is working` : ended;
  return (
    <>
      {unconfirmed.map((computer) => (
        <ThreadErrorNotice
          key={computer.computerId}
          error={null}
          summary={pilotUnconfirmedText(computer.name)}
          retry={null}
          action={
            restart.pending
              ? null
              : { label: t`Restart computer`, onPress: () => restart.run(computer) }
          }
        />
      ))}
      {text ? (
        <GlassSurface
          style={{
            marginTop: 12,
            borderRadius: 999,
            paddingStart: 16,
            paddingEnd: 6,
            paddingVertical: 4,
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
          fallbackStyle={{
            borderRadius: 14,
            borderWidth: 1,
            borderColor: tokens.glassStroke,
            backgroundColor: tokens.glassFill,
          }}
        >
          <View accessibilityLiveRegion="polite" style={{ flex: 1 }}>
            <Text style={{ ...typeScale.footnote, color: tokens.foreground }}>{text}</Text>
          </View>
          {working ? (
            <NativeActionButton
              label={t({ message: "Stop", context: "computer command preview" })}
              size="compact"
              fill={false}
              prominence="secondary"
              busy={stop.pending}
              style={{ minWidth: 64, minHeight: 36, alignSelf: "center" }}
              onPress={() => stop.run()}
            />
          ) : null}
        </GlassSurface>
      ) : null}
    </>
  );
}
