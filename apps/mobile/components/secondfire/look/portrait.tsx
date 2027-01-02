import { botAvatarPhoto, isBotAvatarFileUrl } from "@secondfire/contracts";
import type { Gaze, PortraitRoster } from "@secondfire/core";
import { eyeArcs, portraitArt, portraitGaze } from "@secondfire/core";
import { lookMotion, portraitShadow } from "@secondfire/secondfire-brand/look";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ImageURISource } from "react-native";
import { Image, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { G, Path } from "react-native-svg";
import { mobileLogoAvatarActivity as store } from "../../../lib/bots/logo-avatar-activity";
import { useSecondfireMotion } from "../../../lib/bots/secondfire-motion";
import { useResolvedAppearance } from "../../../lib/native/native";
import type { BotAvatarProps } from "../../bots/bot-avatar";

const EyePath = Animated.createAnimatedComponent(Path);

function Eyes({
  path,
  fill,
  center,
  phase,
}: {
  path: string;
  fill: string;
  center: number;
  phase: number;
}) {
  const active = useSecondfireMotion();
  const lid = useSharedValue(1);
  useEffect(() => {
    if (!active) return;
    const { duration, curve } = lookMotion.blink;
    const easing = Easing.bezier(...curve);
    const still = duration * 0.955;
    const blink = () =>
      withSequence(
        withTiming(0.1, { duration: duration * 0.021, easing }),
        withTiming(1, { duration: duration * 0.024, easing }),
      );
    lid.value = withDelay(
      still - phase,
      withSequence(blink(), withRepeat(withDelay(still, blink()), -1)),
    );
    return () => {
      cancelAnimation(lid);
      lid.value = 1;
    };
  }, [active, lid, phase]);
  const eyeProps = useAnimatedProps(() => ({
    opacity: 1,
    matrix: [1, 0, 0, lid.value, 0, center * (1 - lid.value)],
  }));
  return <EyePath animatedProps={eyeProps} d={path} fill={fill} />;
}

type Face = { value: string; identity: string; size: number; gaze: Gaze };
function Drawing({ value, identity, size, gaze }: Face) {
  const light = useResolvedAppearance() === "light";
  const art = useMemo(() => portraitArt(value, identity), [value, identity]);
  const { body, front, back, color, detail, eyeColor, eyes, eyeY, shape, phase, pale } = art;
  const shadow = light
    ? {
        shadowColor: portraitShadow.color,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: pale ? portraitShadow.paleOpacity : portraitShadow.opacity,
        shadowRadius: pale ? portraitShadow.paleRadius : portraitShadow.radius,
      }
    : undefined;
  return (
    <View style={[{ width: size, height: size, opacity: gaze === "paused" ? 0.45 : 1 }, shadow]}>
      <Svg width={size} height={size} viewBox="0 0 32 32" accessible={false}>
        {back ? <Path d={back} fill={detail} /> : null}
        <Path d={body} fill={color} />
        {front ? <Path d={front} fill={detail} /> : null}
        {gaze === "paused" || gaze === "finished" ? (
          <G fill="none" stroke={eyeColor} strokeLinecap="round" strokeWidth={1.7}>
            {eyeArcs(shape, gaze).map((d) => (
              <Path key={d} d={d} />
            ))}
          </G>
        ) : gaze === "working" ? (
          <Path
            d={eyes}
            fill={eyeColor}
            transform={`matrix(1 0 0 .74 0 ${eyeY * 0.26 + 4.6 * 0.07})`}
          />
        ) : (
          <Eyes path={eyes} fill={eyeColor} phase={phase} center={eyeY} />
        )}
      </Svg>
    </View>
  );
}

function Photo({ photo, face }: { photo: string; face: Face }) {
  const [failed, fail] = useState(false);
  const [source, setSource] = useState<ImageURISource | undefined>(() =>
    isBotAvatarFileUrl(photo) ? undefined : { uri: photo },
  );
  useEffect(() => {
    if (!isBotAvatarFileUrl(photo)) return;
    let live = true;
    // Only the validated, relative avatar path may carry the current session to its own server.
    void import("../../../lib/api/api")
      .then((api) => api.captureApiRequestContext(null))
      .then(
        ({ apiBase, headers }) => {
          if (live) setSource({ uri: apiBase + photo, headers });
        },
        () => {
          if (live) fail(true);
        },
      );
    return () => {
      live = false;
    };
  }, [photo]);
  if (failed) return <Drawing {...face} />;
  const size = face.size;
  return source ? (
    <Image
      accessible={false}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      source={source}
      onError={() => fail(true)}
    />
  ) : (
    <View style={{ width: size, height: size }} />
  );
}

export function PhonePortrait({
  portraits,
  color,
  identity = color,
  activity,
  composing,
  preview,
  status,
  size = 54,
}: BotAvatarProps & { portraits: PortraitRoster }) {
  const bot = portraits.get(identity);
  const value = preview || botAvatarPhoto(color) ? color : (bot?.value ?? color);
  const live = useSyncExternalStore(store.subscribe, () =>
    store.getActivity(identity, status ?? bot?.status),
  );
  const gaze = preview
    ? "watching"
    : portraitGaze(activity ?? (composing ? "writing" : live), status ?? bot?.status, bot?.paused);
  const face = { value, identity, size, gaze } satisfies Face;
  const photo = botAvatarPhoto(value);
  return photo ? <Photo key={photo} photo={photo} face={face} /> : <Drawing {...face} />;
}
