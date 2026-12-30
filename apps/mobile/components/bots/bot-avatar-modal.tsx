import { useLingui } from "@lingui/react/macro";
import type { BotAvatarSet } from "@secondfire/contracts";
import { parseWardrobe } from "@secondfire/contracts";
import { botLookState } from "@secondfire/core";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSheetPadding } from "../../lib/layout/side-insets";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";
import { AvatarPackPicker } from "./avatar-pack-picker";
import { BotAvatar } from "./bot-avatar";
import { BotLookPicker } from "./bot-look-picker";

export function BotAvatarModal({
  visible,
  bot,
  color,
  avatarSet,
  onColorChange,
  onAvatarSetChange,
  onClose,
}: {
  visible: boolean;
  bot: { id: string; color: string } | null | undefined;
  color: string;
  avatarSet: BotAvatarSet;
  onColorChange: (next: string | ((current: string) => string)) => void;
  onAvatarSetChange: (next: BotAvatarSet) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const sheetPadding = useSheetPadding();
  if (!visible) return null;
  const flames =
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1"; // SECONDFIRE: flames
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <ScrollView
        contentContainerStyle={[{ padding: 24, gap: 16 }, sheetPadding]}
        style={{ backgroundColor: tokens.background }}
      >
        <NativeActionButton label={t`Done`} onPress={onClose} />
        {bot ? (
          <>
            <View style={{ alignItems: "center" }}>
              {/* SECONDFIRE: flames */}
              <BotAvatar preview color={color} avatarSet={avatarSet} identity={bot.id} size={92} />
            </View>
            {!flames && botLookState(color).photo ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => onColorChange(botLookState(bot.color).color)}
                style={{ marginTop: 12 }}
              >
                <Text style={{ color: tokens.mutedForeground, fontSize: 15 }}>
                  {t`Remove photo`}
                </Text>
              </Pressable>
            ) : null}
            {/* SECONDFIRE: flames */}
            {!flames && (
              <AvatarPackPicker
                label={t`Icon set`}
                value={avatarSet}
                onChange={(next) => {
                  onAvatarSetChange(next);
                  onColorChange((current) =>
                    parseWardrobe(current) ? current : botLookState(current).color,
                  );
                }}
              />
            )}
            {/* SECONDFIRE: flames */}
            <BotLookPicker
              value={color}
              identity={bot.id}
              avatarSet={avatarSet}
              onChange={(next) => onColorChange(next)}
            />
          </>
        ) : null}
      </ScrollView>
    </Modal>
  );
}
