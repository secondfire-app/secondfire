import type { cardSummary, PilotSendSummary } from "@rakazo/i18n/secondfire-freefall-actions";
import { fontWeight, typeScale } from "@rakazo/ui-tokens";
import { StyleSheet, Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";
import { SecondfireLoginSummary } from "./secondfire-login-summary";

/** What Pilot is about to send: to whom and what in rows, then the whole text, never cut. */
function SendSummary({ send }: { send: PilotSendSummary }) {
  const tokens = useMobileTokens();
  const words = { ...typeScale.body, color: tokens.foreground };
  const quiet = { ...typeScale.secondary, color: tokens.mutedForeground };
  const part = {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.border,
  };
  return (
    <View testID="pilot-send">
      <Text style={{ ...typeScale.caption, color: tokens.warning, fontWeight: "600" }}>
        {send.waiting}
      </Text>
      <Text accessibilityRole="header" style={{ ...words, fontWeight: "600", marginTop: 2 }}>
        {send.title}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, marginTop: 2 }}>
        {send.place.map((part, index) => (
          <Text key={index} style={quiet}>
            {part}
          </Text>
        ))}
      </View>
      {send.doubt ? (
        <Text
          style={{
            ...words,
            color: tokens.warning,
            fontWeight: fontWeight.medium,
            marginTop: 8,
          }}
        >
          {send.doubt}
        </Text>
      ) : null}
      {send.notes.map((note, index) => (
        <Text
          key={index}
          style={{ ...typeScale.secondary, color: tokens.foreground, marginTop: 8 }}
        >
          {note}
        </Text>
      ))}
      {send.rows.length ? (
        <View style={{ marginTop: 10, gap: 6 }}>
          {send.rows.map(({ label, value }, index) => (
            <View key={index} accessible style={{ flexDirection: "row", gap: 12 }}>
              <Text style={{ ...typeScale.body, color: tokens.mutedForeground, width: "28%" }}>
                {label}
              </Text>
              <Text selectable style={{ ...words, flex: 1, fontWeight: fontWeight.medium }}>
                {value || "—"}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {send.texts.map(({ label, value }, index) => (
        <View key={index} style={part}>
          {send.texts.length > 1 ? (
            <Text style={{ ...quiet, marginBottom: 4 }}>{label}</Text>
          ) : null}
          <Text selectable style={words}>
            {value}
          </Text>
        </View>
      ))}
      {send.adds ? (
        <View style={part}>
          <Text style={{ ...typeScale.secondary, color: tokens.foreground, fontWeight: "600" }}>
            {send.adds.title}
          </Text>
          <Text
            selectable
            style={{ ...typeScale.secondary, color: tokens.foreground, marginTop: 4 }}
          >
            {send.adds.text}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function SecondfireCardSummary({
  summary,
}: {
  summary: NonNullable<ReturnType<typeof cardSummary>>;
}) {
  return "send" in summary ? (
    <SendSummary send={summary} />
  ) : (
    <SecondfireLoginSummary login={summary} />
  );
}
