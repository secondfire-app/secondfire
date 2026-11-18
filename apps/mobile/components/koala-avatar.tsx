import type { KoalaAppearance } from "@rakazo/contracts";
import { parseBotAvatarValue } from "@rakazo/contracts";
import type {
  AvatarMotionMode,
  AvatarPoke,
  KoalaChannel,
  KoalaFacet,
  KoalaState,
  LogoAvatarActivity,
} from "@rakazo/core";
import {
  avatarPokeFrame,
  KOALA_BARE_FROM,
  KOALA_EYES,
  KOALA_LOGO_BACKGROUND,
  KOALA_MOTION,
  KOALA_NOSE_LIGHT,
  KOALA_PIVOTS,
  KOALA_STILL_SMILE_MS,
  koalaDrawing,
  koalaFacetPaths,
  koalaPartPose,
  koalaSmileOpacity,
  koalaSmilePath,
  koalaStateForActivity,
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
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useAvatarOnScreen, usePoke } from "../lib/bots/avatar-life";
import { useLogoAvatarClock } from "../lib/bots/logo-avatar-clock";
import { useMobileTokens } from "../lib/native/native";

const AnimatedG = Animated.createAnimatedComponent(G);
/** Below this size nothing moves; only a koala this large breathes at rest. */
const BLINK_ONLY_BELOW = 24;
const BREATHES_FROM = 64;

/** The dark tile belongs to the light theme only; the page color says which theme this is. */
function lightPage(background: string | undefined): boolean {
  const digits = background?.replace("#", "") ?? "";
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  const value = Number.parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(value)) return true;
  return (value >> 16) * 0.299 + ((value >> 8) & 255) * 0.587 + (value & 255) * 0.114 > 127;
}

type Moving = {
  state: KoalaState;
  still: boolean;
  breathes: boolean;
  /** Milliseconds of a looping state, on the shared clock. */
  loop: SharedValue<number>;
  started: SharedValue<number>;
  /** Milliseconds into a state that plays once. */
  once: SharedValue<number>;
};

/**
 * The definitive koala on the phone: the same drawing and the same eleven movements as web.
 * `state` shows one of them directly; otherwise the run's activity picks the state.
 */
export function KoalaAvatar({
  color,
  identity,
  koalaAppearance,
  size,
  activity,
  state,
  motion,
  pokeable = false,
}: {
  color: string;
  identity?: string;
  koalaAppearance?: KoalaAppearance;
  size: number;
  activity: LogoAvatarActivity;
  state?: KoalaState;
  motion: AvatarMotionMode;
  pokeable?: boolean;
}) {
  const reduced = useReducedMotion();
  const onScreen = useAvatarOnScreen();
  const light = lightPage(useMobileTokens().background);
  const wanted = state ?? koalaStateForActivity(activity);
  const shown: KoalaState = size < BLINK_ONLY_BELOW ? "riposo" : wanted;
  // Below 24 px nothing moves, not even the blink.
  const canMove =
    size >= BLINK_ONLY_BELOW && motion !== "static" && (motion !== "lazy" || shown !== "riposo");
  const still = reduced || !canMove || !onScreen;
  const plays = KOALA_MOTION[shown];
  const loop = useLogoAvatarClock(!still && plays.loop);
  const once = useSharedValue<number>(plays.duration);
  useEffect(() => {
    if (!plays.loop && !(still && !reduced)) {
      // Under Reduce motion nothing moves, but a smile still shows for a second.
      const length = still ? KOALA_STILL_SMILE_MS : plays.duration;
      once.value = 0;
      once.value = withTiming(length, { duration: length, easing: Easing.linear });
    }
    return () => cancelAnimation(once);
  }, [plays, still, reduced, once]);
  const started = useSharedValue(loop.value);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new state restarts its own cycle.
  useEffect(() => {
    started.value = loop.value;
  }, [shown, started, loop]);
  const moving: Moving = {
    state: shown,
    still,
    breathes: size >= BREATHES_FROM,
    loop,
    started,
    once,
  };
  const artwork = (
    <Svg width={size} height={size} viewBox="0 0 56 56" accessible={false} testID="koala-avatar">
      <KoalaArtwork
        color={color}
        identity={identity}
        koalaAppearance={koalaAppearance}
        size={size}
        tile={light && size < KOALA_BARE_FROM}
        moving={moving}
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

function Facets({ facets }: { facets: readonly KoalaFacet[] }) {
  return koalaFacetPaths(facets).map(({ fill, d }) => (
    <Path key={d} d={d} fill={fill} stroke={fill} strokeWidth={0.3} strokeLinejoin="round" />
  ));
}

/** Shared drawing for the moving avatar and the still group seats, in a 56 x 56 box. */
export function KoalaArtwork({
  color,
  identity,
  koalaAppearance,
  size = 56,
  tile = true,
  moving,
}: {
  color: string;
  identity?: string;
  koalaAppearance?: KoalaAppearance;
  /** The size on screen: below 28 the nose has no light and the tuft is one color. */
  size?: number;
  tile?: boolean;
  moving?: Moving;
}) {
  const parsed = parseBotAvatarValue(color);
  const tint = logoAvatarTraits(
    identity || "default",
    "color" in parsed ? parsed.color : undefined,
  ).color;
  const drawing = koalaDrawing(koalaAppearance, tint, size);
  const { nose } = drawing;
  // One Svg can hold several koalas (group seats): the gradient is named after its colors.
  const gradient = `koala-naso-${nose.top.slice(1)}-${nose.bottom.slice(1)}`;
  const part = (channel: KoalaChannel, name: string, children: ReactNode, pivot?: number[]) =>
    moving ? (
      <KoalaPart key={name} name={name} channel={channel} pivot={pivot} moving={moving}>
        {children}
      </KoalaPart>
    ) : (
      <G key={name} testID={name}>
        {children}
      </G>
    );
  const smiles = moving !== undefined && "smile" in KOALA_MOTION[moving.state];
  const square = (cx: number, cy: number) => (
    <Rect
      x={cx - KOALA_EYES.side / 2}
      y={cy - KOALA_EYES.side / 2}
      width={KOALA_EYES.side}
      height={KOALA_EYES.side}
      rx={KOALA_EYES.radius}
      fill={KOALA_EYES.fill}
    />
  );
  const face = (
    <>
      {part("ol", "orecchio-sinistro", <Facets facets={drawing.leftEar} />)}
      {part("od", "orecchio-destro", <Facets facets={drawing.rightEar} />)}
      <G testID="testa">
        <Facets facets={drawing.head} />
      </G>
      <G testID="naso">
        <Path d={nose.path} fill={`url(#${gradient})`} />
        {nose.light ? (
          <Ellipse
            cx={nose.light.cx}
            cy={nose.light.cy}
            rx={nose.light.rx}
            ry={nose.light.ry}
            fill={KOALA_NOSE_LIGHT}
            opacity={nose.light.opacity}
          />
        ) : null}
      </G>
      {KOALA_EYES.centers.map(([cx, cy], index) =>
        part(
          "occhi",
          index === 0 ? "occhio-sinistro" : "occhio-destro",
          <>
            {smiles && moving ? (
              <KoalaEye moving={moving} smile={false}>
                {square(cx, cy)}
              </KoalaEye>
            ) : (
              square(cx, cy)
            )}
            {smiles && moving ? (
              <KoalaEye moving={moving} smile>
                <Path
                  d={koalaSmilePath(cx, cy)}
                  fill="none"
                  stroke={KOALA_EYES.fill}
                  strokeWidth={1.5}
                  strokeLinecap="round"
                />
              </KoalaEye>
            ) : null}
          </>,
          [cx, cy],
        ),
      )}
    </>
  );
  return (
    <>
      {tile ? <Rect width={56} height={56} rx={12} fill={KOALA_LOGO_BACKGROUND} /> : null}
      <Defs>
        <LinearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={nose.top} />
          <Stop offset="1" stopColor={nose.bottom} />
        </LinearGradient>
      </Defs>
      <G transform="translate(4 4) scale(0.8571428571)">
        {moving ? (
          <KoalaPart name="corpo" channel="corpo" moving={moving}>
            {face}
          </KoalaPart>
        ) : (
          face
        )}
      </G>
    </>
  );
}

function elapsed(moving: Moving): number {
  "worklet";
  return KOALA_MOTION[moving.state].loop
    ? (moving.loop.value - moving.started.value + LOGO_AVATAR_LOOP_MS) % LOGO_AVATAR_LOOP_MS
    : moving.once.value;
}

function KoalaPart({
  name,
  channel,
  pivot,
  moving,
  children,
}: {
  name: string;
  channel: KoalaChannel;
  /** The eyes turn around their own centre; the others around the designer's pivots. */
  pivot?: number[];
  moving: Moving;
  children: ReactNode;
}) {
  const [cx = 0, cy = 0] = pivot ?? (channel === "occhi" ? [] : KOALA_PIVOTS[channel]);
  const animatedProps = useAnimatedProps(() => {
    // At rest a small koala only blinks: its breath would be half a pixel.
    const fixed = moving.still || (channel === "corpo" && !moving.breathes);
    const pose = koalaPartPose(moving.state, channel, elapsed(moving), fixed);
    const radians = (pose.rotate * Math.PI) / 180;
    const a = Math.cos(radians) * pose.scaleX;
    const b = Math.sin(radians) * pose.scaleX;
    const c = -Math.sin(radians) * pose.scaleY;
    const d = Math.cos(radians) * pose.scaleY;
    return {
      opacity: 1,
      matrix: [a, b, c, d, pose.x + cx - a * cx - c * cy, pose.y + cy - b * cx - d * cy] as [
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
    <AnimatedG animatedProps={animatedProps} testID={name}>
      {children}
    </AnimatedG>
  );
}

/** The square eye fades out while the smiling arc fades in, and back. */
function KoalaEye({
  moving,
  smile,
  children,
}: {
  moving: Moving;
  smile: boolean;
  children: ReactNode;
}) {
  const animatedProps = useAnimatedProps(() => {
    const shown = koalaSmileOpacity(moving.state, moving.once.value, moving.still);
    return { opacity: smile ? shown : 1 - shown };
  });
  return <AnimatedG animatedProps={animatedProps}>{children}</AnimatedG>;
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
