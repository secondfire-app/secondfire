import { useLingui } from "@lingui/react/macro";
import type { PilotMessage } from "@secondfire/i18n/secondfire-pilot";
import {
  pilotStartedText,
  pilotUnconfirmedText,
  pilotUntoldText,
} from "@secondfire/i18n/secondfire-pilot";
import { typeScale } from "@secondfire/ui-tokens";
import type { ReactNode } from "react";
import { AccessibilityInfo, Alert, Platform, Pressable, Text, View } from "react-native";
import type { PilotChat } from "../../lib/computers/secondfire-pilot-chat";
import {
  useAnnouncements,
  usePilotAllow,
  usePilotChat,
  usePilotRestart,
} from "../../lib/computers/secondfire-pilot-chat";
import { useMobileTokens } from "../../lib/native/native";
import { GlassSurface } from "../native/glass-surface";
import { NativeActionButton } from "../native/native-action-button";
import { NativeSymbol } from "../native/native-symbol";
import { ThreadErrorNotice } from "./thread-error-notice";

/** Above the message box: Pilot at work with its Stop, what Stop did, or what waits for a tap. */
export function SecondfirePilotBar({ chat, focused }: { chat: PilotChat; focused: boolean }) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const pilot = usePilotChat(chat, focused, Alert.alert);
  const restart = usePilotRestart(Alert.alert);
  const allow = usePilotAllow(Alert.alert);
  const { working, ended, stop } = pilot;
  const unconfirmed = pilot.unconfirmed.map((computer) => ({
    key: computer.computerId,
    text: pilotUnconfirmedText(computer.name),
    action: restart.pending
      ? null
      : { label: t`Restart computer`, onPress: () => restart.run(computer) },
  }));
  const untold = pilot.untold.flatMap((bot) => {
    const text = pilotUntoldText(bot.name, bot.receivers, bot.manager);
    const action =
      bot.manager && !allow.pending ? { label: t`Allow`, onPress: () => allow.run(bot) } : null;
    return text ? [{ key: bot.botId, text, action }] : [];
  });
  const notices = [...unconfirmed, ...untold];
  const started = pilot.started ? pilotStartedText() : null;
  const status: PilotMessage | null = working ? { title: t`Pilot is working` } : ended;
  // Android reads live regions; VoiceOver has to be told.
  useAnnouncements([...notices.map(({ text }) => text), started, status], (message) => {
    if (focused && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  });
  return (
    <>
      {notices.map(({ key, text, action }) => (
        <ThreadErrorNotice
          key={key}
          summary={text.title}
          error={text.body}
          retry={null}
          action={action}
        />
      ))}
      {started ? (
        <PilotRow {...started}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t`Close`}
            onPress={pilot.closeStarted}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          >
            <NativeSymbol
              ios="xmark.circle.fill"
              android="close-circle"
              size={20}
              color={tokens.mutedForeground}
            />
          </Pressable>
        </PilotRow>
      ) : null}
      {status ? (
        <PilotRow {...status}>
          {working ? (
            <NativeActionButton
              label={t({ message: "Stop", context: "computer command preview" })}
              size="compact"
              fill={false}
              busy={stop.pending}
              style={{ minWidth: 72, minHeight: 44, alignSelf: "center" }}
              onPress={() => stop.run()}
            />
          ) : null}
        </PilotRow>
      ) : null}
    </>
  );
}

function PilotRow({ title, body, children }: PilotMessage & { children: ReactNode }) {
  const tokens = useMobileTokens();
  return (
    <GlassSurface
      style={{
        marginTop: 12,
        borderRadius: 26,
        paddingStart: 16,
        paddingEnd: children ? 4 : 16,
        paddingVertical: 4,
        minHeight: 52,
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
      <View accessible accessibilityLiveRegion="polite" style={{ flex: 1, paddingVertical: 6 }}>
        <Text style={{ ...typeScale.footnote, fontWeight: "600", color: tokens.foreground }}>
          {title}
        </Text>
        {body ? (
          <Text style={{ ...typeScale.footnote, color: tokens.mutedForeground }}>{body}</Text>
        ) : null}
      </View>
      {children}
    </GlassSurface>
  );
}
