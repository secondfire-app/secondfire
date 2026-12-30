import { useLingui } from "@lingui/react/macro";
import { lookHeight } from "@secondfire/secondfire-brand/look";
import type { IconName } from "@secondfire/secondfire-brand/look-icons";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "./drawing";
import type { PhoneTab } from "./tabs";
import { type, useInk } from "./theme";

type Item = { key: PhoneTab; icon: IconName; label: string };
export function PhoneBar({
  current,
  count,
  go,
  ask,
}: {
  current: PhoneTab;
  count?: number;
  go: (tab: PhoneTab) => void;
  ask: () => void;
}) {
  const { t } = useLingui();
  const ink = useInk();
  const { bottom, left, right } = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const compact = width - left - right < 365 || fontScale > 1.15;
  const items: Item[] = [
    { key: "home", icon: "dashboard", label: t({ message: "Home", context: "app section" }) },
    { key: "chat", icon: "chat", label: t`Chat` },
    { key: "automations", icon: "repeat", label: t`Automations` },
    { key: "more", icon: "more", label: t`More` },
  ];
  const askLabel = t({ message: "Ask", context: "phone Home" });
  const n = count && current !== "home" ? count : 0;
  const surface = {
    borderColor: ink.lineStrong,
    backgroundColor: ink.tileTop,
    borderRadius: 32,
    borderWidth: 1,
    height: lookHeight.phone.bottomBar,
    alignItems: "center",
    justifyContent: "center",
  } as const;
  return (
    <View
      style={{
        backgroundColor: ink.page,
        paddingTop: 6,
        paddingBottom: Math.max(8, bottom - 12),
        paddingLeft: left + (compact ? 8 : 16),
        paddingRight: right + (compact ? 8 : 16),
        gap: compact ? 6 : 10,
        justifyContent: "center",
        flexDirection: "row",
      }}
    >
      <View
        accessibilityRole="tablist"
        style={[
          surface,
          { flexDirection: "row", paddingHorizontal: 3, flex: 1, maxWidth: compact ? 340 : 282 },
        ]}
      >
        {items.map(({ key, label, icon }) => {
          const selected = key === current;
          const color = selected ? ink.text : ink.textSoft;
          const badge = key === "home" ? n : 0;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={badge ? t`${label}, ${badge} waiting` : label}
              style={({ pressed }) => ({
                flex: key === "automations" ? 1.54 : 1,
                minWidth: 44,
                height: 54,
                gap: 2,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 28,
                backgroundColor: selected || pressed ? ink.raisedStrong : undefined,
              })}
              onPress={() => go(key)}
            >
              <Icon name={icon} color={color} size={23} />
              <Text style={type("barName", color)} adjustsFontSizeToFit numberOfLines={1}>
                {label}
              </Text>
              {badge ? (
                <View
                  style={{
                    position: "absolute",
                    left: "50%",
                    marginLeft: 5,
                    top: 4,
                    minWidth: 19,
                    minHeight: 19,
                    borderRadius: 10,
                    paddingHorizontal: 5,
                    backgroundColor: ink.needsYouDot,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={type("barName", ink.decideText)}>{badge}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={askLabel}
        onPress={ask}
        style={({ pressed }) => [
          surface,
          { width: compact ? 59 : 66, gap: 2, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Icon name="speak" color={ink.text} size={23} />
        <Text style={type("barName", ink.text)} numberOfLines={1} adjustsFontSizeToFit>
          {askLabel}
        </Text>
      </Pressable>
    </View>
  );
}
