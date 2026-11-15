import { resolvePersonaColorDef } from "./bot-avatar-colors.js";

// Geometry copied unchanged from assets-koala/logo/animato/koala-parti.svg (Leonardo).
export const KOALA_LOGO_PARTS: ReadonlyArray<{
  name: string;
  polygons: ReadonlyArray<{ tone: "t1" | "t2" | "t3" | "t4" | "t5" | "fondo"; points: string }>;
}> = [
  {
    name: "orecchio-sinistro",
    polygons: [
      {
        tone: "t4",
        points: "15,20.5 10.5,29.5 14.5,30 18.5,22",
      },
      {
        tone: "t3",
        points: "9.5,18.5 1.5,17 9,8.5",
      },
      {
        tone: "t4",
        points: "9.5,18.5 9,8.5 19,10.5",
      },
      {
        tone: "t3",
        points: "9.5,18.5 19,10.5 15,20.5",
      },
      {
        tone: "t4",
        points: "9.5,18.5 15,20.5 10.5,29.5",
      },
      {
        tone: "t5",
        points: "9.5,18.5 10.5,29.5 3.5,26",
      },
      {
        tone: "t4",
        points: "9.5,18.5 3.5,26 1.5,17",
      },
    ],
  },
  {
    name: "orecchio-destro",
    polygons: [
      {
        tone: "t5",
        points: "41,20.5 45.5,29.5 41.5,30 37.5,22",
      },
      {
        tone: "t4",
        points: "46.5,18.5 54.5,17 47,8.5",
      },
      {
        tone: "t5",
        points: "46.5,18.5 47,8.5 37,10.5",
      },
      {
        tone: "t4",
        points: "46.5,18.5 37,10.5 41,20.5",
      },
      {
        tone: "t5",
        points: "46.5,18.5 41,20.5 45.5,29.5",
      },
      {
        tone: "t4",
        points: "46.5,18.5 45.5,29.5 52.5,26",
      },
      {
        tone: "t3",
        points: "46.5,18.5 52.5,26 54.5,17",
      },
    ],
  },
  {
    name: "testa",
    polygons: [
      {
        tone: "t1",
        points: "28,31 15,20.5 28,18.5",
      },
      {
        tone: "t2",
        points: "28,31 28,18.5 41,20.5",
      },
      {
        tone: "t2",
        points: "28,31 41,20.5 45.5,30",
      },
      {
        tone: "t3",
        points: "28,31 45.5,30 39,42",
      },
      {
        tone: "t4",
        points: "28,31 39,42 28,47.5",
      },
      {
        tone: "t3",
        points: "28,31 28,47.5 17,42",
      },
      {
        tone: "t2",
        points: "28,31 17,42 10.5,30",
      },
      {
        tone: "t1",
        points: "28,31 10.5,30 15,20.5",
      },
    ],
  },
  {
    name: "naso",
    polygons: [
      {
        tone: "fondo",
        points: "28,25.5 33,31.5 32,40.5 24,40.5 23,31.5",
      },
    ],
  },
  {
    name: "occhio-sinistro",
    polygons: [
      {
        tone: "fondo",
        points: "16.9,28.9 19.9,28.9 19.9,31.9 16.9,31.9",
      },
    ],
  },
  {
    name: "occhio-destro",
    polygons: [
      {
        tone: "fondo",
        points: "36.1,28.9 39.1,28.9 39.1,31.9 36.1,31.9",
      },
    ],
  },
] as const;
export const KOALA_LOGO_TONES = {
  t1: "#FFFFFF",
  t2: "#EDEDED",
  t3: "#C9C9C9",
  t4: "#A8A8A8",
  t5: "#8F8F8F",
} as const;

// Approved artwork color, independent of the application UI palette.
export const KOALA_LOGO_BACKGROUND = "#0B0B0B";

/** Only the nose carries the validated bot color; neutral bots keep the uncolored mark. */
export function koalaLogoNoseColor(identity: string, color?: string): string {
  const resolved = resolvePersonaColorDef(identity, color);
  if (resolved.id === "gray") return "#64748B";
  const hex = resolved.hex.slice(1);
  const expanded = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const channels = [0, 2, 4].map((offset) =>
    Number.parseInt(expanded.slice(offset, offset + 2), 16),
  );
  const max = Math.max(...channels);
  const min = Math.min(...channels);
  const neutral = resolved.id === "white" || max === min || (max <= 20 && max - min <= 4);
  return neutral ? KOALA_LOGO_BACKGROUND : resolved.hex;
}
