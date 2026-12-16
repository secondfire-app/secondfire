export const symbolColors = {
  light: "#4F5BD5",
  dark: "#6571E1",
  ink: "#FFFFFF",
  graphite: "#18191C",
} as const;
// The approved paths stay separate so the two cuts can light up in sequence.
export const symbolTransform = "translate(8.96 9.32) scale(0.72)";
export const symbolCuts = [
  "M17 60L3 46V30L16 11V20L20 24L31 13L34 1L46 13V24L38 32L22 36L14 44V54Z",
  "M31 62L21 52V47L27 41L43 37L52 28V15L61 29V46L45 62Z",
] as const;
