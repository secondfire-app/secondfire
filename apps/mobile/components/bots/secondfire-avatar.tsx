import type { SecondfireAppearance } from "@secondfire/secondfire-brand/appearance";
import {
  SECONDFIRE_COLORLESS_FUR,
  SECONDFIRE_EYES,
  SECONDFIRE_VIEWBOX,
  secondfireDrawing,
  secondfireFacetPaths,
} from "@secondfire/secondfire-brand/drawing";
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import { useContext, useMemo } from "react";
import Svg, { Path, Rect } from "react-native-svg";

export function SecondfireAvatar({
  size,
  color,
  identity,
  preview,
}: {
  size: number;
  color?: string | null;
  identity?: string;
  preview?: SecondfireAppearance;
}) {
  const preferences = useContext(SecondfirePreferencesContext);
  const appearance = preview ?? (identity ? preferences?.data?.agents[identity] : undefined);
  const tint = color?.split("::")[0];
  const drawing = useMemo(
    () => secondfireDrawing(appearance, tint ?? SECONDFIRE_COLORLESS_FUR, size, true),
    [appearance, tint, size],
  );

  return (
    <Svg width={size} height={size} viewBox={SECONDFIRE_VIEWBOX} accessible={false}>
      {[drawing.leftEar, drawing.rightEar, drawing.head].flatMap((facets, index) =>
        secondfireFacetPaths(facets).map(({ fill, d }) => (
          <Path key={`${index}:${d}`} d={d} fill={fill} stroke={fill} strokeWidth={0.3} />
        )),
      )}
      <Path d={drawing.nose.path} fill={drawing.nose.bottom} />
      {SECONDFIRE_EYES.centers.map(([x, y]) => (
        <Rect
          key={x}
          x={x - 1.5}
          y={y - 1.5}
          width={SECONDFIRE_EYES.side}
          height={SECONDFIRE_EYES.side}
          rx={SECONDFIRE_EYES.radius}
          fill={SECONDFIRE_EYES.fill}
        />
      ))}
    </Svg>
  );
}
