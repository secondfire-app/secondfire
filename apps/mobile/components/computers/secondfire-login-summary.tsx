import { useNow } from "@secondfire/chat-ui/hooks";
import type { LoginSummary } from "@secondfire/i18n/secondfire-freefall-actions";
import { remainingTime } from "@secondfire/i18n/secondfire-freefall-actions";
import { Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";

export function SecondfireLoginSummary({ login }: { login: LoginSummary }) {
  const tokens = useMobileTokens();
  const now = useNow(1000);
  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
          columnGap: 8,
        }}
      >
        <Text style={{ color: tokens.mutedForeground, fontSize: 13 }}>{login.heading}</Text>
        <Text style={{ color: tokens.mutedForeground, fontSize: 13 }}>{login.company}</Text>
      </View>
      <Text style={{ color: tokens.foreground, fontSize: 16, fontWeight: "600" }}>
        {login.title}
      </Text>
      <View
        style={{
          borderRadius: 10,
          borderWidth: 1,
          borderColor: tokens.border,
          paddingHorizontal: 10,
        }}
      >
        {login.rows.map(([label, value], index) => (
          <View
            key={label}
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "space-between",
              paddingVertical: 8,
              columnGap: 10,
              rowGap: 2,
              borderTopWidth: index ? 1 : 0,
              borderColor: tokens.border,
            }}
          >
            <Text style={{ color: tokens.mutedForeground, fontSize: 14 }}>{label}</Text>
            <Text
              selectable
              style={{
                color: tokens.foreground,
                fontSize: 14,
                fontWeight: "500",
                writingDirection: "ltr",
              }}
            >
              {value}
            </Text>
          </View>
        ))}
      </View>
      <Text style={{ color: tokens.mutedForeground, fontSize: 13, fontVariant: ["tabular-nums"] }}>
        {login.once} {remainingTime(login.expiresAt, now)}
      </Text>
    </View>
  );
}
