import type { cardSummary, PilotSendSummary } from "@secondfire/i18n/secondfire-freefall-actions";
import { fontWeight, typeScale } from "@secondfire/ui-tokens";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";
import { NativeSymbol } from "../native/native-symbol";
import { SecondfireLoginSummary } from "./secondfire-login-summary";

function Rows({ rows }: { rows: PilotSendSummary["rows"] }) {
  const tokens = useMobileTokens();
  if (!rows.length) return null;
  return (
    <View style={{ marginTop: 10, gap: 6 }}>
      {rows.map(({ label, value }, index) => (
        <View key={index} accessible style={{ flexDirection: "row", gap: 12 }}>
          <Text style={{ ...typeScale.body, color: tokens.mutedForeground, width: "28%" }}>
            {label}
          </Text>
          <Text
            selectable
            style={{
              ...typeScale.body,
              color: tokens.foreground,
              flex: 1,
              fontWeight: fontWeight.medium,
            }}
          >
            {value || "—"}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** What Pilot is about to send: to whom and what in rows, then the whole text, never cut. */
function SendSummary({ send }: { send: PilotSendSummary }) {
  const tokens = useMobileTokens();
  const [open, setOpen] = useState(false);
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
      <Rows rows={send.rows} />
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
      {send.address ? (
        <View style={part}>
          <Text style={quiet}>{send.address.title}</Text>
          <Text selectable style={{ ...typeScale.secondary, color: tokens.foreground }}>
            {send.address.value}
          </Text>
        </View>
      ) : null}
      {send.adds ? (
        <View style={part}>
          <Text style={{ ...words, fontWeight: fontWeight.medium }}>{send.adds.title}</Text>
          <Rows rows={send.adds.rows} />
        </View>
      ) : null}
      {send.quiet ? (
        <View style={{ ...part, paddingTop: 0 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((shown) => !shown)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              minHeight: 44,
            }}
          >
            <Text style={{ ...quiet, flex: 1 }}>
              {`${send.quiet.title} ${send.quiet.rows.length}`}
            </Text>
            <NativeSymbol
              ios={open ? "chevron.up" : "chevron.down"}
              android={open ? "chevron-up" : "chevron-down"}
              size={14}
              color={tokens.mutedForeground}
            />
          </Pressable>
          {open ? <Rows rows={send.quiet.rows} /> : null}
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
