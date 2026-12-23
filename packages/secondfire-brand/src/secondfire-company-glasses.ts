/**
 * Koala fork, koala dell'azienda (21/11/2026): the brand's sunglasses the company's koala always
 * wears (decision of the owner), copied from Leonardo's `grafica/koala-azienda/v2/svg`. Polygons on
 * the koala's grid (viewBox -4.667 -4.667 65.333 65.333), drawn as the last group over the face:
 * `occhiali.svg` from 28 px up, `occhiali-piccoli.svg` below (a stronger rim and reflection).
 */
/** The palette's white («Staff White»): for the company it means «Senza colore». */
const PALETTE_WHITE = "#FFFFFF";

/**
 * The fur of the company's koala: the palette's white is «Senza colore», the neutral grey, since
 * a white koala without a tile is lost on a light page.
 */
export function secondfireCompanyFur(color: string | undefined, colorless: string) {
  return !color || color.toUpperCase() === PALETTE_WHITE ? colorless : color;
}

type SecondfireGlassPart = { points: string; fill: string; opacity?: number };

export const SECONDFIRE_COMPANY_GLASSES: readonly SecondfireGlassPart[] = [
  {
    points: "9.10,24.30 21.30,24.30 21.10,29.80 19.05,33.90 11.55,33.90 9.30,29.80",
    fill: "#ECECEF",
  },
  { points: "10.00,25.20 20.40,25.20 20.30,28.60 10.10,28.60", fill: "#26262A" },
  {
    points: "10.10,28.60 20.30,28.60 20.20,29.60 18.60,33.00 12.00,33.00 10.20,29.60",
    fill: "#4A4A50",
  },
  { points: "11.60,26.20 14.60,26.20 12.20,30.60 11.40,30.60", fill: "#FFFFFF", opacity: 0.6 },
  { points: "16.40,26.20 17.60,26.20 15.20,30.60 14.00,30.60", fill: "#FFFFFF", opacity: 0.35 },
  { points: "6.60,24.60 10.00,24.60 10.00,26.00 6.80,26.20", fill: "#BDBDC2" },
  {
    points: "46.90,24.30 34.70,24.30 34.90,29.80 36.95,33.90 44.45,33.90 46.70,29.80",
    fill: "#ECECEF",
  },
  { points: "46.00,25.20 35.60,25.20 35.70,28.60 45.90,28.60", fill: "#26262A" },
  {
    points: "45.90,28.60 35.70,28.60 35.80,29.60 37.40,33.00 44.00,33.00 45.80,29.60",
    fill: "#4A4A50",
  },
  { points: "44.40,26.20 41.40,26.20 43.80,30.60 44.60,30.60", fill: "#FFFFFF", opacity: 0.6 },
  { points: "39.60,26.20 38.40,26.20 40.80,30.60 42.00,30.60", fill: "#FFFFFF", opacity: 0.35 },
  { points: "49.40,24.60 46.00,24.60 46.00,26.00 49.20,26.20", fill: "#BDBDC2" },
  {
    points:
      "20.20,25.60 23.40,23.20 28.00,22.00 32.60,23.20 35.80,25.60 35.80,26.80 32.40,24.40 28.00,23.40 23.60,24.40 20.20,26.80",
    fill: "#ECECEF",
  },
];

export const SECONDFIRE_COMPANY_GLASSES_SMALL: readonly SecondfireGlassPart[] = [
  {
    points: "8.50,23.70 21.90,23.70 21.70,29.80 19.35,34.50 11.25,34.50 8.70,29.80",
    fill: "#ECECEF",
  },
  { points: "10.00,25.20 20.40,25.20 20.30,28.60 10.10,28.60", fill: "#26262A" },
  {
    points: "10.10,28.60 20.30,28.60 20.20,29.60 18.60,33.00 12.00,33.00 10.20,29.60",
    fill: "#4A4A50",
  },
  { points: "11.60,26.20 15.60,26.20 12.60,31.40 11.40,31.40", fill: "#FFFFFF", opacity: 0.75 },
  { points: "6.60,24.60 10.00,24.60 10.00,26.00 6.80,26.20", fill: "#BDBDC2" },
  {
    points: "47.50,23.70 34.10,23.70 34.30,29.80 36.65,34.50 44.75,34.50 47.30,29.80",
    fill: "#ECECEF",
  },
  { points: "46.00,25.20 35.60,25.20 35.70,28.60 45.90,28.60", fill: "#26262A" },
  {
    points: "45.90,28.60 35.70,28.60 35.80,29.60 37.40,33.00 44.00,33.00 45.80,29.60",
    fill: "#4A4A50",
  },
  { points: "44.40,26.20 40.40,26.20 43.40,31.40 44.60,31.40", fill: "#FFFFFF", opacity: 0.75 },
  { points: "49.40,24.60 46.00,24.60 46.00,26.00 49.20,26.20", fill: "#BDBDC2" },
  {
    points:
      "20.20,25.60 23.40,22.80 28.00,21.60 32.60,22.80 35.80,25.60 35.80,27.20 32.40,24.40 28.00,23.40 23.60,24.40 20.20,27.20",
    fill: "#ECECEF",
  },
];
