import { useLingui } from "@lingui/react/macro";
import type { AvatarMotionMode, LogoAvatarActivity } from "@rakazo/core";
import { botEyeColor, morbideColors, morbideLook, morbideNames, morbideValue } from "@rakazo/core";
import { useMorbide } from "@rakazo/koala-brand/preferences";
import { useSyncExternalStore } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useAvatarOnScreen } from "../../lib/bots/avatar-life";
import { createMotionPreference } from "../../lib/bots/koala-reduced-motion";
import { mobileLogoAvatarActivity as store } from "../../lib/bots/logo-avatar-activity";
import { useMobileTokens } from "../../lib/native/native";

const motionPreference = createMotionPreference(() => AccessibilityInfo);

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
export function MorbideAvatar(props: Props) {
  const active = useAvatarOnScreen();
  const reduced = useSyncExternalStore(motionPreference.subscribe, motionPreference.snapshot);
  const live = useSyncExternalStore(store.subscribe, () =>
    store.getActivity(props.identity ?? "", props.status),
  );
  const moving =
    !reduced && (props.preview || (props.motion !== undefined && props.motion !== "static"));
  const art = useMorbide({
    ...props,
    moving,
    paused: !active || reduced === undefined,
    activity: props.activity ?? (props.composing ? "writing" : live),
  });
  return <Drawing art={art} size={props.size} />;
}
function Drawing({ art, size }: { art: ReturnType<typeof useMorbide>; size: number }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${art.units} ${art.units}`} accessible={false}>
      {art.edge && (
        <Path d={art.body} stroke={art.edge} strokeWidth={(2 * art.units) / size} fill="none" />
      )}
      <Path d={art.body} fill={art.color} />
      <Path d={art.eyes} fill={botEyeColor} />
    </Svg>
  );
}
export function MorbidePicker({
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
  const { shape, color } = morbideLook(value, identity);
  return (
    <View style={styles.picker}>
      {[morbideNames, morbideColors].map((items, row) => (
        <View
          key={row === 0 ? "shape" : "color"}
          style={styles.row}
          accessibilityLabel={row === 0 ? t`Shape` : t`Color`}
        >
          {items.map((item, i) => {
            const form = typeof item === "string";
            const selected = form ? i === shape : item.hex === color;
            const next = form ? morbideValue(i, color) : morbideValue(shape, item.hex);
            return (
              <Pressable
                key={form ? item : item.id}
                accessibilityRole="button"
                accessibilityLabel={form ? item : i18n._(item.label)}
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
                        { backgroundColor: item.hex, borderColor: tokens.border },
                      ]}
                    />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
function Still({ value }: { value: string }) {
  const art = useMorbide({ color: value, size: 32, moving: false, paused: true });
  return <Drawing art={art} size={32} />;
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
