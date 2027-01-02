import { useLingui } from "@lingui/react/macro";
import { lookHeight } from "@secondfire/secondfire-brand/look";
import type { IconName } from "@secondfire/secondfire-brand/look-icons";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassSurface } from "../../../native/glass-surface";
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
  const room = width - left - right;
  const compact = room < 365 || fontScale > 1.15;
  const tight = room < 350 && fontScale > 1.15;
  const inset = tight ? 4 : compact ? 8 : 16;
  const items: Item[] = [
    { key: "home", icon: "dashboard", label: t({ message: "Home", context: "app section" }) },
    { key: "chat", icon: "chat", label: t`Chat` },
    { key: "automations", icon: "repeat", label: t`Automations` },
    { key: "more", icon: "more", label: t`More` },
  ];
  const askLabel = t({ message: "Ask", context: "phone Home" });
  const n = count && current !== "home" ? count : 0;
  const fallback = {
    borderColor: ink.light ? ink.line : ink.lineStrong,
    backgroundColor: ink.glass,
    borderWidth: 0.75,
    shadowColor: ink.glassShadow,
    shadowOpacity: ink.light ? 0.13 : 0.3,
    shadowRadius: ink.light ? 13 : 15,
    shadowOffset: { width: 0, height: ink.light ? 8 : 10 },
  };
  const surface = { borderRadius: 32, height: lookHeight.phone.bottomBar };
  return (
    <View
      style={{
        ...(current === "chat"
          ? { backgroundColor: ink.page, paddingTop: 6 }
          : { position: "absolute", bottom: 0, left: 0, right: 0 }),
        paddingBottom: Math.max(8, bottom - 12),
        paddingLeft: left + inset,
        paddingRight: right + inset,
        gap: tight ? 4 : compact ? 6 : 10,
        justifyContent: "center",
        flexDirection: "row",
      }}
    >
      <GlassSurface
        style={[surface, { flex: 1, maxWidth: compact ? 340 : 282 }]}
        fallbackStyle={fallback}
      >
        <View
          accessibilityRole="tablist"
          style={{
            flex: 1,
            flexDirection: "row",
            paddingHorizontal: tight ? 2 : 3,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {items.map(({ key, label, icon }) => {
            const selected = key === current;
            const color = selected ? ink.text : ink.textSoft;
            const badge = key === "home" ? n : 0;
            return (
              <Pressable
                key={key}
                accessibilityRole="tab"
                aria-selected={selected}
                accessibilityLabel={badge ? t`${label}, ${badge} waiting` : label}
                style={({ pressed }) => ({
                  // At larger text sizes let the labels take their own width first.
                  ...(fontScale > 1
                    ? { flexGrow: 1, flexShrink: 1 }
                    : { flex: key === "automations" ? (compact ? 2 : 1.54) : 1 }),
                  minWidth: 44,
                  height: 54,
                  gap: 2,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 28,
                  backgroundColor: selected || pressed ? ink.selected : undefined,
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
      </GlassSurface>
      <GlassSurface style={[surface, { width: compact ? 59 : 66 }]} fallbackStyle={fallback}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={askLabel}
          onPress={ask}
          style={({ pressed }) => ({
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            gap: 2,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Icon name="speak" color={ink.text} size={23} />
          <Text style={type("barName", ink.text)} numberOfLines={1} adjustsFontSizeToFit>
            {askLabel}
          </Text>
        </Pressable>
      </GlassSurface>
    </View>
  );
}
