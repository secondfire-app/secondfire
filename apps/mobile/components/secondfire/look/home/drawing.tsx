import type { AppMarkName } from "@secondfire/secondfire-brand/look-app-marks";
import { appMarks } from "@secondfire/secondfire-brand/look-app-marks";
import type { DrawingPart, IconName } from "@secondfire/secondfire-brand/look-icons";
import { icons } from "@secondfire/secondfire-brand/look-icons";
import { symbolColors, symbolCuts, symbolTransform } from "@secondfire/secondfire-brand/symbol";
import { View } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

function draw(part: DrawingPart) {
  if ("d" in part) return <Path key={part.d} {...part} />;
  if ("r" in part) return <Circle key={`${part.cx} ${part.cy} ${part.r}`} {...part} />;
  return <Rect key={`${part.x} ${part.y} ${part.width} ${part.height}`} {...part} />;
}

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      color={color}
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
    >
      {icons[name].map(draw)}
    </Svg>
  );
}

export function Badge({ name }: { name: AppMarkName }) {
  return (
    <View
      style={{
        position: "absolute",
        right: -9,
        bottom: -8,
        width: 20,
        height: 20,
        padding: 2,
        borderRadius: 6.5,
        backgroundColor: symbolColors.ink,
      }}
    >
      <Svg width={16} height={16} viewBox="0 0 16 16" accessible={false}>
        {appMarks[name].map(draw)}
      </Svg>
    </View>
  );
}

export function Mark() {
  return (
    <Svg width={24} height={24} viewBox="0 0 64 64" accessible={false}>
      <Rect width={64} height={64} rx={16} fill={symbolColors.blue} />
      <G transform={symbolTransform}>
        {symbolCuts.map((d) => (
          <Path key={d} d={d} fill={symbolColors.ink} />
        ))}
      </G>
    </Svg>
  );
}
