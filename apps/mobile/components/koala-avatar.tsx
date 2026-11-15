import type { KoalaAppearance } from "@rakazo/contracts";
import { parseBotAvatarValue } from "@rakazo/contracts";
import type { AvatarMotionMode, AvatarPoke, LogoAvatarActivity } from "@rakazo/core";
import {
  avatarPokeFrame,
  KOALA_LOGO_BACKGROUND,
  KOALA_LOGO_TONES,
  KOALA_PART_ORIGINS,
  koalaLogoNoseColor,
  koalaLogoParts,
  koalaPartTransform,
  LOGO_AVATAR_LOOP_MS,
  logoAvatarTraits,
} from "@rakazo/core";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { Pressable } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { G, Polygon, Rect } from "react-native-svg";
import { useAvatarOnScreen, usePoke } from "../lib/avatar-life";
import { useLogoAvatarClock } from "../lib/logo-avatar-clock";

const AnimatedG = Animated.createAnimatedComponent(G);

/** The supplied Koala parts, with the same four motions and pivots as web. */
export function KoalaAvatar({
  color,
  identity,
  koalaAppearance,
  size,
  activity,
  motion,
  pokeable = false,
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
  const artwork = (
    <Svg width={size} height={size} viewBox="0 0 56 56" accessible={false} testID="koala-avatar">
      <KoalaArtwork
        color={color}
        identity={identity}
        koalaAppearance={koalaAppearance}
        renderPart={(part, children) => (
          <KoalaPart
            key={part.name}
            part={part}
            activity={activity}
            still={still}
            milliseconds={milliseconds}
            started={started}
            errorTime={errorTime}
          >
            {children}
          </KoalaPart>
        )}
      />
    </Svg>
  );
  return pokeable ? (
    <PokeableLogoAvatar enabled={!still} size={size}>
      {artwork}
    </PokeableLogoAvatar>
  ) : (
    artwork
  );
}

/** Shared geometry and color selection for the moving avatar and still group seats. */
export function KoalaArtwork({
  color,
  identity,
  koalaAppearance,
  renderPart,
}: {
  color: string;
  identity?: string;
  koalaAppearance?: KoalaAppearance;
  renderPart?: (part: ReturnType<typeof koalaLogoParts>[number], children: ReactNode) => ReactNode;
}) {
  const parsed = parseBotAvatarValue(color);
  const nose = koalaLogoNoseColor(
    identity ?? "default",
    logoAvatarTraits(identity || "default", "color" in parsed ? parsed.color : undefined).color,
  );
  return (
    <>
      <Rect width={56} height={56} rx={12} fill={KOALA_LOGO_BACKGROUND} />
      <G transform="translate(4 4) scale(0.8571428571)">
        {koalaLogoParts(koalaAppearance).map((part) => {
          const polygons = part.polygons.map(({ tone, points }) => {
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
          });
          return renderPart ? (
            renderPart(part, polygons)
          ) : (
            <G key={part.name} testID={part.name}>
              {polygons}
            </G>
          );
        })}
      </G>
    </>
  );
}

function KoalaPart({
  part,
  children,
  activity,
  still,
  milliseconds,
  started,
  errorTime,
}: {
  part: ReturnType<typeof koalaLogoParts>[number];
  children: ReactNode;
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
      {children}
    </AnimatedG>
  );
}

/** Reuse the existing tap clips without allocating a second continuous clock. */
function PokeableLogoAvatar({
  enabled,
  size,
  children,
}: {
  enabled: boolean;
  size: number;
  children: ReactNode;
}) {
  const poke = useSharedValue<AvatarPoke | null>(null);
  const pokeProgress = useSharedValue(1);
  const play = usePoke({ poke, pokeProgress }, enabled);
  const style = useAnimatedStyle(() => {
    const extra = poke.value ? avatarPokeFrame(poke.value, pokeProgress.value) : null;
    return {
      transform: [
        { translateY: (extra?.translateY ?? 0) * size },
        { rotate: `${extra?.rotate ?? 0}deg` },
        { scaleY: extra?.scaleY ?? 1 },
      ],
    };
  });
  useEffect(() => {
    if (!enabled) {
      cancelAnimation(pokeProgress);
      poke.value = null;
      pokeProgress.value = 1;
    }
    return () => cancelAnimation(pokeProgress);
  }, [enabled, poke, pokeProgress]);
  // Like the original avatar, this is a visual toy rather than an accessible action.
  return (
    <Pressable accessible={false} onPress={play}>
      <Animated.View style={style}>{children}</Animated.View>
    </Pressable>
  );
}
