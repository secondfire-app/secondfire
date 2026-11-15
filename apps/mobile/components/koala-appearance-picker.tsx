import { useLingui } from "@lingui/react/macro";
import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import {
  BOT_COLOR_LIST,
  KOALA_EARS,
  KOALA_NOSES,
  koalaAppearanceForIndex,
} from "@rakazo/contracts";
import { botLookState } from "@rakazo/core";
import { koalaAppearanceLabels } from "@rakazo/i18n/koala-appearance";
import { Pressable, Text, View } from "react-native";
import { useMobileTokens } from "../lib/native";
import { BotAvatar } from "./bot-avatar";

/** Native counterpart of the web appearance editor; new agents only choose a color. */
export function KoalaAppearancePicker({
  value,
  identity,
  koalaAppearance = koalaAppearanceForIndex(0),
  onAppearanceChange,
  onChange,
  photoSelected = false,
  disabled = false,
}: {
  value: string;
  photoSelected?: boolean;
  identity?: string;
  avatarSet?: BotAvatarSet;
  organicIdentities?: readonly string[];
  koalaAppearance?: KoalaAppearance;
  onAppearanceChange?: (appearance: KoalaAppearance) => void;
  onChange: (value: string, identity?: string) => void;
  disabled?: boolean;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const { photo, color } = botLookState(value);
  const labels = koalaAppearanceLabels();
  const choice = (appearance: KoalaAppearance, label: string, selected: boolean) => (
    <Pressable
      key={label}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={() => onAppearanceChange?.(appearance)}
      style={{ width: 58, alignItems: "center", gap: 6 }}
    >
      <View
        style={{
          width: 58,
          height: 58,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 14,
          borderWidth: selected ? 1.5 : 1,
          borderColor: selected ? tokens.foreground : tokens.border,
        }}
      >
        <BotAvatar color={color} identity={identity} koalaAppearance={appearance} size={38} />
      </View>
      <Text
        style={{
          fontSize: 11.5,
          color: selected ? tokens.foreground : tokens.mutedForeground,
          fontWeight: selected ? "500" : "400",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 24 }}>
      {onAppearanceChange ? (
        <>
          <View>
            <Label>{t`Ears`}</Label>
            <View accessibilityRole="radiogroup" style={grid}>
              {KOALA_EARS.map((ears) =>
                choice(
                  { ...koalaAppearance, ears },
                  labels.ears[ears],
                  ears === koalaAppearance.ears,
                ),
              )}
            </View>
          </View>
          <View>
            <Label>{t`Nose`}</Label>
            <View accessibilityRole="radiogroup" style={grid}>
              {KOALA_NOSES.map((nose) =>
                choice(
                  { ...koalaAppearance, nose },
                  labels.noses[nose],
                  nose === koalaAppearance.nose,
                ),
              )}
            </View>
          </View>
        </>
      ) : null}
      <View>
        <Label>{t`Color`}</Label>
        <View accessibilityRole="radiogroup" style={grid}>
          {BOT_COLOR_LIST.map((option) => {
            const selected =
              !photoSelected && !photo && color.toLowerCase() === option.hex.toLowerCase();
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityLabel={labels.colors[option.id]}
                accessibilityState={{ checked: selected, disabled }}
                disabled={disabled}
                onPress={() => onChange(option.hex)}
                style={{
                  width: 34,
                  height: 34,
                  padding: 2.5,
                  borderRadius: 17,
                  borderWidth: 1.5,
                  borderColor: selected ? tokens.foreground : "transparent",
                }}
              >
                <View
                  style={{
                    flex: 1,
                    borderRadius: 13,
                    backgroundColor: option.hex,
                    borderWidth: 1,
                    borderColor: tokens.border,
                  }}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
const grid = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
function Label({ children }: { children: string }) {
  const tokens = useMobileTokens();
  return (
    <Text style={{ color: tokens.foreground, fontSize: 16, fontWeight: "600", marginBottom: 12 }}>
      {children}
    </Text>
  );
}
