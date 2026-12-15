import { useLingui } from "@lingui/react/macro";
import { Pressable, Text } from "react-native";
import { useMobileTokens } from "../../lib/native/native";

export function PreviewBadge() {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  return (
    <Text
      pointerEvents="none"
      style={{
        position: "absolute",
        start: 8,
        bottom: 8,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        overflow: "hidden",
        backgroundColor: tokens.background,
        color: tokens.foreground,
        fontSize: 13,
      }}
    >
      {t`Preview only`}
    </Text>
  );
}

export function PreviewSurface({ onHint }: { onHint: () => void }) {
  const { t } = useLingui();
  return (
    <Pressable
      accessible={false}
      accessibilityLabel={t`Bot screen preview`}
      onPress={onHint}
      style={{ position: "absolute", inset: 0 }}
    />
  );
}
