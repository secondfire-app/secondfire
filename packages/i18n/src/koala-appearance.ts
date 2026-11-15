import { t } from "@lingui/core/macro";

/** Labels shared by the web and phone appearance editors. */
export function koalaAppearanceLabels() {
  return {
    ears: {
      classiche: t`Classic ears`,
      punta: t`Pointed`,
      piccole: t`Small ears`,
      grandi: t`Large ears`,
      basse: t`Low ears`,
    },
    noses: {
      classico: t`Classic nose`,
      rombo: t`Diamond`,
      largo: t`Wide`,
      lungo: t`Long`,
      triangolo: t`Triangle`,
      esagono: t`Hexagon`,
      scudo: t`Shield`,
      piccolo: t`Small nose`,
    },
    colors: {
      white: t`White`,
      violet: t`Violet`,
      green: t`Green`,
      orange: t`Orange`,
      cyan: t`Cyan`,
      blue: t`Blue`,
      yellow: t`Yellow`,
      brown: t`Brown`,
      red: t`Red`,
      magenta: t`Pink`,
      gray: t`Gray`,
    } as Record<string, string>,
  };
}
