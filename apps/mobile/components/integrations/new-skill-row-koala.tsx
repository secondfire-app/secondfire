import { useLingui } from "@lingui/react/macro";
import type { TextStyle, ViewStyle } from "react-native";
import { Pressable, Text } from "react-native";
import type { MobileMe } from "../../lib/api/mobile-types";
import { canCreateSkills } from "../../lib/settings/skill-access-koala";
import { Chevron } from "../ui/row-accessories";

export function NewSkillRow({
  me,
  onPress,
  styles,
}: {
  me: Pick<MobileMe, "canCreateSkills"> | undefined;
  onPress: () => void;
  styles: { row: ViewStyle; pressed: ViewStyle; title: TextStyle; grow: ViewStyle };
}) {
  const { t } = useLingui();
  if (!canCreateSkills(me)) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={[styles.title, styles.grow]}>{t`New skill`}</Text>
      <Chevron />
    </Pressable>
  );
}
