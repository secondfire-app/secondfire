import { useLingui } from "@lingui/react/macro";
import { MAX_FONT_SCALE, typeScale } from "@secondfire/ui-tokens";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";
import { translucentColor } from "../../lib/appearance/color";
import { useMobileTokens } from "../../lib/native/native";
import type { ThreadColumnPadding } from "../../lib/thread/scroll/thread-edges";

export function SecondfireThreadNotice({
  children,
  showReview,
  color,
}: {
  children: ReactNode;
  showReview: boolean;
  color: string;
}) {
  const { t } = useLingui();
  return (
    <>
      {showReview && (
        <Text accessibilityLiveRegion="polite" style={{ color, marginVertical: 8 }}>
          {t`Johnny può leggere questa chat per la revisione sperimentale.`}
        </Text>
      )}
      {children}
    </>
  );
}

/** The footer takes over the bottom safe area from the composer while it has a label. */
export function SecondfireWorkStatusLine({
  label,
  focused,
  columnPadding,
  keyboardProgress,
  restingInset,
  onHeight,
}: {
  label: string | null;
  focused: boolean;
  columnPadding: ThreadColumnPadding;
  keyboardProgress: SharedValue<number>;
  restingInset: number;
  onHeight: (height: number) => void;
}) {
  const tokens = useMobileTokens();
  const inset = useAnimatedStyle(() => ({
    paddingBottom:
      label && restingInset > 0
        ? interpolate(keyboardProgress.value, [0, 1], [restingInset, 8])
        : 0,
  }));
  useEffect(() => {
    if (focused && label && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibilityWithOptions(label, { queue: true });
    }
  }, [focused, label]);
  return (
    <Animated.View style={[columnPadding, inset]}>
      <View
        accessibilityLiveRegion={focused ? "polite" : "none"}
        onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      >
        {label ? (
          <Text
            accessibilityLabel={label}
            numberOfLines={2}
            textBreakStrategy="balanced"
            lineBreakStrategyIOS="standard"
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{
              ...typeScale.footnote,
              color: translucentColor(tokens.foreground, 0.68),
              fontWeight: "500",
              textAlign: "center",
            }}
          >
            {label}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}
