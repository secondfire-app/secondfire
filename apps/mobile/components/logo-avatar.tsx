import type { KoalaAppearance } from "@rakazo/contracts";
import { parseBotAvatarValue } from "@rakazo/contracts";
import type { AvatarMotionMode, LogoAvatarActivity } from "@rakazo/core";
import {
  KOALA_LOGO_BACKGROUND,
  KOALA_LOGO_TONES,
  KOALA_PART_ORIGINS,
  koalaLogoNoseColor,
  koalaLogoParts,
  koalaPartTransform,
  LOGO_AVATAR_LOOP_MS,
  logoAvatarTraits,
} from "@rakazo/core";
import { useEffect } from "react";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { G, Polygon, Rect } from "react-native-svg";
import { useAvatarOnScreen } from "../lib/avatar-life";
import { useLogoAvatarClock } from "../lib/logo-avatar-clock";

const AnimatedG = Animated.createAnimatedComponent(G);

/** The supplied Koala parts, with the same four motions and pivots as web. */
export function LogoAvatar({
  color,
  identity,
  koalaAppearance,
  size,
  activity,
  motion,
}: {
  color: string;
  identity?: string;
  koalaAppearance?: KoalaAppearance;
  size: number;
  activity: LogoAvatarActivity;
  motion: AvatarMotionMode;
  pokeable?: boolean;
}) {
  const reduced = useReducedMotion();
  const onScreen = useAvatarOnScreen();
  const canMove = size >= 24 && motion !== "static" && (motion !== "lazy" || activity !== "idle");
  const still = reduced || !canMove || !onScreen;
  const milliseconds = useLogoAvatarClock(!still && activity !== "error");
  const errorTime = useSharedValue(700);
  useEffect(() => {
    if (activity === "error" && !still) {
      errorTime.value = 0;
      errorTime.value = withTiming(700, { duration: 700, easing: Easing.linear });
    }
    return () => cancelAnimation(errorTime);
  }, [activity, still, errorTime]);
  const started = useSharedValue(milliseconds.value);
  useEffect(() => {
    started.value = milliseconds.value;
  }, [activity, started, milliseconds]);
  const parsed = parseBotAvatarValue(color);
  const nose = koalaLogoNoseColor(
    identity ?? "default",
    logoAvatarTraits(identity || "default", "color" in parsed ? parsed.color : undefined).color,
  );
  return (
    <Svg width={size} height={size} viewBox="0 0 56 56" accessible={false} testID="koala-avatar">
      <Rect width={56} height={56} rx={12} fill={KOALA_LOGO_BACKGROUND} />
      <G transform="translate(4 4) scale(0.8571428571)">
        {koalaLogoParts(koalaAppearance).map((part) => (
          <KoalaPart
            key={part.name}
            part={part}
            nose={nose}
            activity={activity}
            still={still}
            milliseconds={milliseconds}
            started={started}
            errorTime={errorTime}
          />
        ))}
      </G>
    </Svg>
  );
}

function KoalaPart({
  part,
  nose,
  activity,
  still,
  milliseconds,
  started,
  errorTime,
}: {
  part: ReturnType<typeof koalaLogoParts>[number];
  nose: string;
  activity: LogoAvatarActivity;
  still: boolean;
  milliseconds: SharedValue<number>;
  started: SharedValue<number>;
  errorTime: SharedValue<number>;
}) {
  const animatedProps = useAnimatedProps(() => {
    const elapsed =
      activity === "error"
        ? errorTime.value
        : (milliseconds.value - started.value + LOGO_AVATAR_LOOP_MS) % LOGO_AVATAR_LOOP_MS;
    const frame = koalaPartTransform(activity, part.name, elapsed, still);
    const [cx = 0, cy = 0] = KOALA_PART_ORIGINS[part.name] ?? [];
    const radians = (frame.rotate * Math.PI) / 180;
    const a = Math.cos(radians) * frame.scaleX;
    const b = Math.sin(radians) * frame.scaleX;
    const c = -Math.sin(radians) * frame.scaleY;
    const d = Math.cos(radians) * frame.scaleY;
    return {
      opacity: 1,
      matrix: [a, b, c, d, frame.x + cx - a * cx - c * cy, frame.y + cy - b * cx - d * cy] as [
        number,
        number,
        number,
        number,
        number,
        number,
      ],
    };
  });
  return (
    <AnimatedG animatedProps={animatedProps} testID={part.name}>
      {part.polygons.map(({ tone, points }) => {
        const fill =
          tone === "fondo"
            ? part.name === "naso"
              ? nose
              : KOALA_LOGO_BACKGROUND
            : KOALA_LOGO_TONES[tone];
        return (
          <Polygon
            key={points}
            points={points}
            fill={fill}
            stroke={fill}
            strokeWidth={0.15}
            strokeLinejoin="round"
          />
        );
      })}
    </AnimatedG>
  );
}
