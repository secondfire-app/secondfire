import { useId } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useInk } from "./theme";

/** The scroll area continues under the system status and the floating bottom controls. */
export function PageFade() {
  const ink = useInk();
  const { top, bottom } = useSafeAreaInsets();
  const id = useId().replaceAll(":", "");
  const above = Math.max(0, top - 21);
  const below = Math.max(42, bottom + 34);
  return (
    <>
      {[true, false].map((first) => {
        const key = id + (first ? "top" : "bottom");
        const inset = first ? above : below;
        return (
          <View
            key={key}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              ...(first ? { top: 0 } : { bottom: 0 }),
              height: inset + 34,
            }}
          >
            <Svg width="100%" height="100%" accessible={false}>
              <Defs>
                <LinearGradient
                  id={key}
                  x1={0}
                  x2={0}
                  y1={first ? "100%" : "0%"}
                  y2={first ? "0%" : "100%"}
                >
                  <Stop offset="0" stopColor={ink.page} stopOpacity={0} />
                  <Stop
                    offset={(first ? 0 : 18) / (inset + 34)}
                    stopColor={ink.page}
                    stopOpacity={first ? 0 : 0.9}
                  />
                  <Stop offset={34 / (inset + 34)} stopColor={ink.page} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={`url(#${key})`} />
            </Svg>
          </View>
        );
      })}
    </>
  );
}
