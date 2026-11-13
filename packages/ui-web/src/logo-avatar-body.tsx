import {
  KOALA_LOGO_BACKGROUND,
  KOALA_LOGO_PARTS,
  KOALA_LOGO_TONES,
  koalaLogoNoseColor,
} from "@rakazo/core";
import { memo } from "react";

/** Supplied Koala geometry; the saved bot color belongs only to the nose. */
export const LogoAvatarBody = memo(function LogoAvatarBody({
  color,
}: {
  id: string;
  color: string;
  originalOrange?: boolean;
}) {
  const tones = KOALA_LOGO_TONES;
  const nose = koalaLogoNoseColor("default", color);
  return (
    <g className="logo-avatar-art">
      {KOALA_LOGO_PARTS.map((part) => (
        <g key={part.name} data-parte={part.name}>
          {part.polygons.map(({ tone, points }) => (
            <polygon
              key={points}
              points={points}
              fill={
                tone === "fondo"
                  ? part.name === "naso"
                    ? nose
                    : KOALA_LOGO_BACKGROUND
                  : tones[tone]
              }
              stroke={
                tone === "fondo"
                  ? part.name === "naso"
                    ? nose
                    : KOALA_LOGO_BACKGROUND
                  : tones[tone]
              }
              strokeWidth="0.15"
              strokeLinejoin="round"
            />
          ))}
        </g>
      ))}
    </g>
  );
});
