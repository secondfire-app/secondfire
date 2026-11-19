import { useLingui } from "@lingui/react/macro";
import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import {
  BOT_COLOR_LIST,
  convertKoalaAppearance,
  DEFAULT_KOALA_APPEARANCE,
  KOALA_EARS,
  KOALA_FURS,
  KOALA_NOSES,
  koalaAppearanceForColor,
} from "@rakazo/contracts";
import { botLookState } from "@rakazo/core";
import { koalaAppearanceLabels } from "@rakazo/i18n/koala-appearance";
import { Pressable, Text, View } from "react-native";
import { useMobileTokens } from "../lib/native/native";
import { BotAvatar } from "./bots/bot-avatar";

/**
 * Native counterpart of the web choice: ears, nose, fur and color, with «A sorpresa».
 * Koala fork (19/11/2026): the color is the fur's and the nose is dark, so every color goes
 * with both furs.
 */
export function KoalaAppearancePicker({
  value,
  identity,
  koalaAppearance = DEFAULT_KOALA_APPEARANCE,
  onAppearanceChange,
  onSurprise,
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
  /** Asks for a look and a color nobody in the company wears yet. */
  onSurprise?: () => void;
  onChange: (value: string, identity?: string) => void;
  disabled?: boolean;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const { photo, color } = botLookState(value);
  const labels = koalaAppearanceLabels();
  // A look this version does not know is shown, and saved, as the starting koala.
  const shown = koalaAppearanceForColor(convertKoalaAppearance(koalaAppearance), color);
  const choice = (appearance: KoalaAppearance, label: string, selected: boolean) => (
    <Pressable
      key={label}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={() => onAppearanceChange?.(koalaAppearanceForColor(appearance, color))}
      style={{
        width: 60,
        height: 60,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 18,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? tokens.foreground : tokens.border,
      }}
    >
      <BotAvatar color={color} identity={identity} koalaAppearance={appearance} size={48} />
    </Pressable>
  );
  return (
    <View style={{ gap: 20 }}>
      {onSurprise ? (
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={onSurprise}
          style={{
            alignSelf: "center",
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 18,
            borderRadius: 22,
            backgroundColor: tokens.secondary,
          }}
        >
          <Text style={{ color: tokens.foreground, fontSize: 16, fontWeight: "600" }}>
            {t`Surprise me`}
          </Text>
        </Pressable>
      ) : null}
      {onAppearanceChange ? (
        <>
          <View>
            <Label>{t`Ears`}</Label>
            <View accessibilityRole="radiogroup" style={grid}>
              {KOALA_EARS.map((ears) =>
                choice({ ...shown, ears }, t`Ears: ${labels.ears[ears]}`, ears === shown.ears),
              )}
            </View>
          </View>
          <View>
            <Label>{t`Nose`}</Label>
            <View accessibilityRole="radiogroup" style={grid}>
              {KOALA_NOSES.map((nose) =>
                choice({ ...shown, nose }, t`Nose: ${labels.noses[nose]}`, nose === shown.nose),
              )}
            </View>
          </View>
          <View>
            <Label>{t`Fur`}</Label>
            <View accessibilityRole="radiogroup" style={grid}>
              {KOALA_FURS.map((fur) =>
                choice({ ...shown, fur }, t`Fur: ${labels.furs[fur]}`, fur === shown.fur),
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
            const name = labels.colors[option.id] ?? t`Color`;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityLabel={t`Color: ${name}`}
                accessibilityState={{ checked: selected, disabled }}
                disabled={disabled}
                onPress={() => onChange(option.hex)}
                style={{
                  width: 44,
                  height: 44,
                  padding: 4,
                  borderRadius: 22,
                  borderWidth: 2,
                  borderColor: selected ? tokens.foreground : "transparent",
                }}
              >
                <View
                  style={{
                    flex: 1,
                    borderRadius: 16,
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
    <Text style={{ color: tokens.mutedForeground, fontSize: 14, marginBottom: 8 }}>{children}</Text>
  );
}
