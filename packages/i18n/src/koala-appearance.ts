import { t } from "@lingui/core/macro";

/** Labels shared by the web and phone appearance editors. */
export function koalaAppearanceLabels() {
  return {
    ears: {
      classiche: t({ message: "Classic ears", context: "Koala ears" }),
      punta: t({ message: "Pointed", context: "Koala ears" }),
      piccole: t({ message: "Small ears", context: "Koala ears" }),
      grandi: t({ message: "Large ears", context: "Koala ears" }),
      basse: t({ message: "Low ears", context: "Koala ears" }),
    },
    noses: {
      classico: t({ message: "Classic nose", context: "Koala nose" }),
      rombo: t({ message: "Diamond", context: "Koala nose" }),
      largo: t({ message: "Wide", context: "Koala nose" }),
      lungo: t({ message: "Long", context: "Koala nose" }),
      triangolo: t({ message: "Triangle", context: "Koala nose" }),
      esagono: t({ message: "Hexagon", context: "Koala nose" }),
      scudo: t({ message: "Shield", context: "Koala nose" }),
      piccolo: t({ message: "Small nose", context: "Koala nose" }),
    },
    colors: {
      white: t({ message: "White", context: "Koala color" }),
      violet: t({ message: "Violet", context: "Koala color" }),
      green: t({ message: "Green", context: "Koala color" }),
      orange: t({ message: "Orange", context: "Koala color" }),
      cyan: t({ message: "Cyan", context: "Koala color" }),
      blue: t({ message: "Blue", context: "Koala color" }),
      yellow: t({ message: "Yellow", context: "Koala color" }),
      brown: t({ message: "Brown", context: "Koala color" }),
      red: t({ message: "Red", context: "Koala color" }),
      magenta: t({ message: "Pink", context: "Koala color" }),
      gray: t({ message: "Gray", context: "Koala color" }),
    } as Record<string, string>,
  };
}
