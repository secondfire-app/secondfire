import type { KoalaAppearance } from "@rakazo/koala-brand/appearance";
import {
  KOALA_COLORLESS_FUR,
  KOALA_EYES,
  KOALA_VIEWBOX,
  koalaDrawing,
  koalaFacetPaths,
} from "@rakazo/koala-brand/drawing";
import { KoalaPreferencesContext } from "@rakazo/koala-brand/preferences";
import { useContext, useMemo } from "react";
import Svg, { Path, Rect } from "react-native-svg";

export function KoalaAvatar({
  size,
  color,
  identity,
  preview,
}: {
  size: number;
  color?: string | null;
  identity?: string;
  preview?: KoalaAppearance;
}) {
  const preferences = useContext(KoalaPreferencesContext);
  const appearance = preview ?? (identity ? preferences?.data?.agents[identity] : undefined);
  const tint = color?.split("::")[0];
  const drawing = useMemo(
    () => koalaDrawing(appearance, tint ?? KOALA_COLORLESS_FUR, size, true),
    [appearance, tint, size],
  );

  return (
    <Svg width={size} height={size} viewBox={KOALA_VIEWBOX} accessible={false}>
      {[drawing.leftEar, drawing.rightEar, drawing.head].flatMap((facets, index) =>
        koalaFacetPaths(facets).map(({ fill, d }) => (
          <Path key={`${index}:${d}`} d={d} fill={fill} stroke={fill} strokeWidth={0.3} />
        )),
      )}
      <Path d={drawing.nose.path} fill={drawing.nose.bottom} />
      {KOALA_EYES.centers.map(([x, y]) => (
        <Rect
          key={x}
          x={x - 1.5}
          y={y - 1.5}
          width={KOALA_EYES.side}
          height={KOALA_EYES.side}
          rx={KOALA_EYES.radius}
          fill={KOALA_EYES.fill}
        />
      ))}
    </Svg>
  );
}
