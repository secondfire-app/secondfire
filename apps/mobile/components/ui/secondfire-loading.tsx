import { symbolColors, symbolCuts, symbolTransform } from "@rakazo/koala-brand/symbol";
import { useEffect } from "react";
import { View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { useSecondfireMotion } from "../../lib/bots/secondfire-motion";
import { useResolvedAppearance } from "../../lib/native/native";

const size = 48;

export default function SecondfireLoading({ label }: { label: string }) {
  const dark = useResolvedAppearance() === "dark";
  const moving = useSecondfireMotion();
  const time = useSharedValue(0);
  useEffect(() => {
    if (!moving) return;
    time.value = withRepeat(withTiming(1650, { duration: 1650, easing: Easing.linear }), -1);
    return () => {
      cancelAnimation(time);
      time.value = 0;
    };
  }, [moving, time]);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{
        alignSelf: "center",
        width: size,
        height: size,
        borderRadius: 10.5,
        backgroundColor: dark ? symbolColors.dark : symbolColors.light,
      }}
    >
      {symbolCuts.map((d, index) => (
        <Cut key={d} d={d} delay={index * 160} time={time} />
      ))}
    </View>
  );
}

function Cut({ d, delay, time }: { d: string; delay: number; time: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const elapsed = Math.max(0, time.value - delay);
    return {
      opacity: interpolate(elapsed, [0, 396, 759, 1650], [1, 0.48, 1, 1]),
      transform: [
        { translateY: interpolate(elapsed, [0, 396, 759, 1023, 1650], [0, 2, -0.75, 0, 0]) },
      ],
    };
  });
  return (
    <Animated.View style={[{ position: "absolute" }, style]}>
      <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
        <Path transform={symbolTransform} d={d} fill={symbolColors.ink} />
      </Svg>
    </Animated.View>
  );
}
