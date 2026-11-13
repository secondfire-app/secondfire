import { KOALA_LOGO_PARTS, KOALA_LOGO_TONES, koalaLogoTheme } from "@rakazo/core";
import { memo } from "react";

/** Supplied Koala geometry; the saved bot color belongs only to the background. */
export const LogoAvatarBody = memo(function LogoAvatarBody({
  color,
}: {
  id: string;
  color: string;
  originalOrange?: boolean;
}) {
  const tones = KOALA_LOGO_TONES[koalaLogoTheme(color)];
  return (
    <g className="logo-avatar-art">
      {KOALA_LOGO_PARTS.map((part) => (
        <g key={part.name} data-parte={part.name}>
          {part.polygons.map(({ tone, points }) => (
            <polygon
              key={points}
              points={points}
              fill={tone === "fondo" ? color : tones[tone]}
              stroke={tone === "fondo" ? color : tones[tone]}
              strokeWidth="0.15"
              strokeLinejoin="round"
            />
          ))}
        </g>
      ))}
    </g>
  );
});
