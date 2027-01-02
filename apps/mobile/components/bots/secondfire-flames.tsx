import { useLingui } from "@lingui/react/macro";
import type { AvatarMotionMode, LogoAvatarActivity } from "@secondfire/core";
import { flameArt, flameGroups, flameLook, flames, flameValue } from "@secondfire/core";
import { useFlame } from "@secondfire/secondfire-brand/preferences";
import { useContext, useId, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { ClipPath, Defs, G, Path } from "react-native-svg";
import { mobileLogoAvatarActivity as store } from "../../lib/bots/logo-avatar-activity";
import { useSecondfireMotion } from "../../lib/bots/secondfire-motion";
import { useMobileTokens } from "../../lib/native/native";
import { PhonePortraits } from "../secondfire/look/context";
import { PhonePortrait } from "../secondfire/look/portrait";

type Props = {
  size: number;
  color: string;
  identity?: string;
  status?: string;
  activity?: LogoAvatarActivity;
  motion?: AvatarMotionMode;
  composing?: boolean;
  preview?: boolean;
};
export function FlameAvatar(props: Props) {
  const portraits = useContext(PhonePortraits);
  return portraits ? (
    <PhonePortrait {...props} portraits={portraits} />
  ) : (
    <OriginalFlame {...props} />
  );
}
function OriginalFlame(props: Props) {
  const active = useSecondfireMotion();
  const live = useSyncExternalStore(store.subscribe, () =>
    store.getActivity(props.identity ?? "", props.status),
  );
  const moving = props.preview || (props.motion !== undefined && props.motion !== "static");
  const art = useFlame({
    ...props,
    moving,
    paused: !active,
    activity: props.preview ? "idle" : (props.activity ?? (props.composing ? "writing" : live)),
  });
  return <Drawing art={art} size={props.size} />;
}
function Drawing({ art, size }: { art: ReturnType<typeof useFlame>; size: number }) {
  const clip = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${art.units} ${art.units}`} accessible={false}>
      {art.cut && (
        <Defs>
          <ClipPath id={clip}>
            <Path d={art.cut} />
          </ClipPath>
        </Defs>
      )}
      <G transform={art.transform} clipPath={art.cut ? `url(#${clip})` : undefined}>
        {art.back ? <Path d={art.back} fill={art.detail} /> : null}
        {art.edge && (
          <Path
            d={art.body}
            stroke={art.edge}
            strokeWidth={(2 * art.units) / size}
            strokeLinejoin="round"
            fill="none"
          />
        )}
        <Path d={art.body} fill={art.color} />
        {art.front ? <Path d={art.front} fill={art.detail} /> : null}
        <Path d={art.eyes} fill={art.eyeColor} transform={art.gaze} />
      </G>
    </Svg>
  );
}
export function FlamePicker({
  value,
  identity,
  disabled,
  onChange,
}: {
  value: string;
  identity?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t, i18n } = useLingui();
  const tokens = useMobileTokens();
  const { shape, color } = flameLook(value, identity);
  return (
    <View style={styles.picker}>
      {[...flameGroups, undefined].map((group) => {
        const form = Boolean(group);
        const label = group ? i18n._(group.label) : t`Color`;
        return (
          <View key={group?.label.id ?? "color"}>
            <Text
              accessibilityRole="header"
              style={{ color: tokens.foreground, fontWeight: "600" }}
            >
              {label}
            </Text>
            <View style={styles.row} accessibilityLabel={label}>
              {(group?.items ?? flames).map((item, index) => {
                const i = index + (group?.start ?? 0);
                const selected = form ? i === shape : item.hex === color;
                const next = form ? flameValue(i, color) : flameValue(shape, item.hex);
                return (
                  <Pressable
                    key={item.hex}
                    accessibilityRole="button"
                    accessibilityLabel={i18n._(form ? item.shapeLabel : item.colorLabel)}
                    accessibilityState={{ selected, disabled }}
                    disabled={disabled}
                    style={styles.button}
                    onPress={() => onChange(next)}
                  >
                    <View
                      style={[
                        styles.choice,
                        { borderColor: selected ? tokens.foreground : "transparent" },
                      ]}
                    >
                      {form ? (
                        <Still value={next} />
                      ) : (
                        <View
                          style={[
                            styles.swatch,
                            { backgroundColor: item.fill, borderColor: tokens.border },
                          ]}
                        />
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}
function Still({ value, size = 32 }: { value: string; size?: number }) {
  const art = flameArt(value, undefined, size);
  return <Drawing art={art} size={size} />;
}
const styles = {
  picker: { gap: 18 },
  row: { flexDirection: "row", flexWrap: "wrap" },
  button: {
    width: "16.66%",
    minWidth: 44,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  choice: {
    borderWidth: 2,
    borderRadius: 14,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1 },
} as const;

export function IntroFlames({ step }: { step: "team" | "routines" | "models" }) {
  const team = step === "team";
  const shapes = team ? [2, 0, 10] : [step === "routines" ? 6 : 8];
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "center" }}>
      {shapes.map((i) => (
        <Still
          key={i}
          size={team ? (i === 0 ? 108 : 78) : 144}
          value={flameValue(flames.length + i, flames[i]!.hex)}
        />
      ))}
    </View>
  );
}
