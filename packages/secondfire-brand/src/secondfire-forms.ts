import type {
  SecondfireAppearance,
  SecondfireEars,
  SecondfireFur,
  SecondfireNose,
} from "./secondfire-appearance.js";
import {
  convertSecondfireAppearance,
  DEFAULT_SECONDFIRE_APPEARANCE,
} from "./secondfire-appearance.js";

/**
 * The definitive koala (Leonardo, 17 November 2026): faceted fur, a soft nose, four ears,
 * five noses, two fur tones. Every number comes from koala-definitivo.txt.
 */

/** The 56 x 56 grid sits inside a tile of 65.333: the koala fills 86% of the side. */
export const SECONDFIRE_VIEWBOX = "-4.667 -4.667 65.333 65.333";
export const SECONDFIRE_TILE = { x: -4.667, y: -4.667, size: 65.333, radius: 14.5 } as const;
/** The tile behind the koala, and the eyes: never an application color. */
export const SECONDFIRE_LOGO_BACKGROUND = "#0B0B0B";
/** Artwork colors, independent of the application palette. */
export const SECONDFIRE_NOSE_LIGHT = "#FFFFFF";
export const SECONDFIRE_SLEEP_MARK = "#B5B5B5";
export const SECONDFIRE_PARTY_DOT = "#D0D0D0";
/** Below this size the nose has no light and the tuft is one color. */
export const SECONDFIRE_PLAIN_BELOW = 28;
/** From this size up the koala stands without its tile. */
export const SECONDFIRE_BARE_FROM = 112;

const SECONDFIRE_FUR_TONES: Record<SecondfireFur, Record<SecondfireTone, string>> = {
  chiaro: {
    t1: "#FFFFFF",
    t2: "#EDEDED",
    t3: "#C9C9C9",
    t4: "#A8A8A8",
    t5: "#8F8F8F",
    c1: "#FFFFFF",
    c2: "#EDEDED",
  },
  medio: {
    t1: "#D6D6D6",
    t2: "#C4C4C4",
    t3: "#A6A6A6",
    t4: "#8A8A8A",
    t5: "#757575",
    c1: "#FAFAFA",
    c2: "#E6E6E6",
  },
};
type SecondfireTone = "t1" | "t2" | "t3" | "t4" | "t5" | "c1" | "c2";

/**
 * Koala fork, the colored koala (Leonardo, 19 November 2026, grafica/koala-colorato/nota.md):
 * inside the app an agent's fur takes its color and its nose is dark. The logo and the still
 * koalas of koalaSvg (app icons, notifications, emails) keep the white fur and the colored nose.
 */
/** The fur of an agent without a color, or with a neutral one such as «Staff White». */
export const SECONDFIRE_COLORLESS_FUR = "#8E8E93";
/** Medium fur is the agent's color darkened by this share before the tones are taken. */
const SECONDFIRE_MEDIUM_FUR_DARKEN = 0.18;
/** The one nose of every colored koala, top to bottom. */
const SECONDFIRE_DARK_NOSE = { top: "#3A3A3C", bottom: "#0B0B0B" } as const;
const SECONDFIRE_DARK_NOSE_LIGHT = 0.3;
/** Each tone as a share of the way from the fur color toward white (255) or black (0). */
const COLORED_TONES: Record<SecondfireTone, readonly [toward: number, share: number]> = {
  t1: [255, 0.16],
  t2: [255, 0],
  t3: [0, 0.12],
  t4: [0, 0.22],
  t5: [0, 0.32],
  c1: [255, 0.6],
  c2: [255, 0.45],
};

type Point = readonly [number, number];
interface EarShape {
  pivot: Point;
  /** The closed outline; its third- and second-to-last points are where the ear joins the head. */
  rim: readonly Point[];
  /** The light tuft, or the share of the way from the pivot to the first five rim points. */
  tuft: readonly Point[] | number;
  extra?: readonly { tone: SecondfireTone; points: readonly Point[] }[];
}

const EARS: Record<SecondfireEars, EarShape> = {
  classiche: {
    pivot: [7.6, 21.6],
    rim: [
      [-2, 23.5],
      [-0.6, 15.6],
      [5.6, 10.6],
      [13.2, 11.2],
      [17.4, 15.4],
      [15, 20.5],
      [10, 29.5],
      [1.4, 31.2],
    ],
    tuft: 0.56,
  },
  piegate: {
    pivot: [7.4, 23.6],
    rim: [
      [-2.6, 26.4],
      [-2.4, 19.4],
      [1.4, 15.4],
      [12.6, 14.2],
      [17, 16.8],
      [15, 20.5],
      [10, 29.5],
      [0.6, 32.2],
    ],
    tuft: [
      [-0.6, 25],
      [0.4, 29.6],
      [6, 29.4],
    ],
    extra: [
      {
        tone: "t5",
        points: [
          [1.4, 15.4],
          [12.6, 14.2],
          [8, 22.4],
        ],
      },
      {
        tone: "t3",
        points: [
          [1.4, 15.4],
          [8, 22.4],
          [1, 21],
        ],
      },
    ],
  },
  ciuffo: {
    pivot: [8.4, 20.4],
    rim: [
      [2.4, 33.6],
      [1.6, 30.2],
      [-1.4, 31.6],
      [-0.4, 27.6],
      [-3, 27.2],
      [-1, 23],
      [-0.4, 16.8],
      [4.8, 12],
      [12.6, 11.6],
      [17.2, 15.4],
      [15, 20.5],
      [10, 29.5],
      [4.2, 31.4],
    ],
    tuft: [
      [3.4, 22.4],
      [3.8, 17.6],
      [7.2, 14.6],
      [11.8, 14.6],
      [14.2, 17.2],
    ],
    extra: [
      {
        tone: "c2",
        points: [
          [4.2, 31.4],
          [2.4, 33.6],
          [1.6, 30.2],
        ],
      },
      {
        tone: "t3",
        points: [
          [1.6, 30.2],
          [-1.4, 31.6],
          [-0.4, 27.6],
        ],
      },
      {
        tone: "c2",
        points: [
          [-0.4, 27.6],
          [-3, 27.2],
          [-1, 23],
        ],
      },
    ],
  },
  alte: {
    pivot: [9.8, 18.8],
    rim: [
      [3.4, 22.6],
      [2.6, 16],
      [6.6, 11.4],
      [12.8, 10.8],
      [17.2, 14],
      [15, 20.5],
      [10, 29.5],
      [5.4, 26.4],
    ],
    tuft: 0.56,
  },
};

/** Where every ear meets the head, under it: no gap opens when an ear turns. */
const EAR_JOIN: readonly Point[] = [
  [14.5, 30],
  [18.5, 22],
];

const HEAD_CENTER: Point = [28, 31];
const HEAD_RIM: readonly Point[] = [
  [14, 19.4],
  [28, 17],
  [42, 19.4],
  [47.4, 31],
  [39.8, 43.4],
  [28, 46.6],
  [16.2, 43.4],
  [8.6, 31],
];
const HEAD_TONES: readonly SecondfireTone[] = ["t1", "t2", "t2", "t3", "t4", "t3", "t2", "t1"];

/** Soft closed curves through the designer's points (closed Catmull-Rom, tension 0.17). */
const NOSES: Record<SecondfireNose, { points: readonly Point[]; path: string }> = {
  classico: {
    points: [
      [28, 24.4],
      [33.4, 28],
      [34.4, 36.4],
      [31.2, 41.4],
      [24.8, 41.4],
      [21.6, 36.4],
      [22.6, 28],
    ],
    path: "M28.00 24.40C29.84 24.40 32.31 25.96 33.40 28.00C34.49 30.04 34.77 34.12 34.40 36.40C34.03 38.68 32.83 40.55 31.20 41.40C29.57 42.25 26.43 42.25 24.80 41.40C23.17 40.55 21.97 38.68 21.60 36.40C21.23 34.12 21.51 30.04 22.60 28.00C23.69 25.96 26.16 24.40 28.00 24.40Z",
  },
  largo: {
    points: [
      [28, 26.28],
      [35.67, 32.18],
      [33.9, 40.44],
      [22.1, 40.44],
      [20.33, 32.18],
    ],
    path: "M28.00 26.28C30.61 26.28 34.67 29.77 35.67 32.18C36.67 34.58 36.21 39.03 33.90 40.44C31.59 41.84 24.41 41.84 22.10 40.44C19.79 39.03 19.33 34.58 20.33 32.18C21.33 29.77 25.39 26.28 28.00 26.28Z",
  },
  lungo: {
    points: [
      [28, 21.77],
      [32.13, 28.26],
      [31.54, 43.6],
      [24.46, 43.6],
      [23.87, 28.26],
    ],
    path: "M28.00 21.77C29.40 21.77 31.53 24.55 32.13 28.26C32.73 31.97 32.84 40.99 31.54 43.60C30.24 46.21 25.76 46.21 24.46 43.60C23.16 40.99 23.27 31.97 23.87 28.26C24.47 24.55 26.60 21.77 28.00 21.77Z",
  },
  triangolo: {
    points: [
      [21.51, 27.72],
      [34.49, 27.72],
      [28, 43.06],
    ],
    path: "M21.51 27.72C22.61 25.11 33.39 25.11 34.49 27.72C35.59 30.33 30.21 43.06 28.00 43.06C25.79 43.06 20.41 30.33 21.51 27.72Z",
  },
  piccolo: {
    points: [
      [28, 27.49],
      [32.13, 32.21],
      [31.3, 39.29],
      [24.7, 39.29],
      [23.87, 32.21],
    ],
    path: "M28.00 27.49C29.40 27.49 31.57 30.21 32.13 32.21C32.69 34.22 32.57 38.09 31.30 39.29C30.04 40.50 25.96 40.50 24.70 39.29C23.43 38.09 23.31 34.22 23.87 32.21C24.43 30.21 26.60 27.49 28.00 27.49Z",
  },
};

export const SECONDFIRE_EYES = {
  centers: [
    [17.2, 30.4],
    [38.8, 30.4],
  ],
  side: 3,
  radius: 0.25,
  fill: SECONDFIRE_LOGO_BACKGROUND,
} as const;

/** The smiling eye: an arc in place of the square, stroke 1.5 with round ends. */
export function secondfireSmilePath(cx: number, cy: number): string {
  return `M${format(cx - 2)} ${format(cy + 0.6)}Q${format(cx)} ${format(cy - 2.6)} ${format(cx + 2)} ${format(cy + 0.6)}`;
}

export interface SecondfireFacet {
  points: string;
  fill: string;
  /** Facets of one layer never overlap; a higher layer is drawn over a lower one. */
  layer: number;
}
interface SecondfireDrawing {
  appearance: SecondfireAppearance;
  leftEar: SecondfireFacet[];
  rightEar: SecondfireFacet[];
  head: SecondfireFacet[];
  nose: {
    path: string;
    /** Vertical gradient, top to bottom. */
    top: string;
    bottom: string;
    light?: { cx: number; cy: number; rx: number; ry: number; opacity: number };
  };
}

const format = (value: number) => value.toFixed(2);
const mirror = ([x, y]: Point): Point => [56 - x, y];
const polygon = (points: readonly Point[]) =>
  points.map(([x, y]) => `${format(x)},${format(y)}`).join(" ");

function ear(
  shape: EarShape,
  side: "left" | "right",
  tones: Record<SecondfireTone, string>,
  plain: boolean,
): SecondfireFacet[] {
  const place = side === "left" ? (point: Point) => point : mirror;
  const [first, second, join]: SecondfireTone[] =
    side === "left" ? ["t3", "t4", "t4"] : ["t4", "t5", "t5"];
  const facet = (
    tone: SecondfireTone,
    points: readonly Point[],
    layer: number,
  ): SecondfireFacet => ({
    points: polygon(points.map(place)),
    fill: tones[plain && tone === "c2" ? "c1" : tone],
    layer,
  });
  const { pivot, rim } = shape;
  const tuft =
    typeof shape.tuft === "number"
      ? rim.slice(0, 5).map(([x, y]): Point => {
          const share = shape.tuft as number;
          return [pivot[0] + (x - pivot[0]) * share, pivot[1] + (y - pivot[1]) * share];
        })
      : shape.tuft;
  return [
    facet(join!, [rim.at(-3)!, rim.at(-2)!, ...EAR_JOIN], 0),
    ...rim.map((point, index) =>
      facet(index % 2 === 0 ? first! : second!, [pivot, point, rim[(index + 1) % rim.length]!], 0),
    ),
    ...tuft
      .slice(0, -1)
      .map((point, index) =>
        facet(index % 2 === 0 ? "c1" : "c2", [pivot, point, tuft[index + 1]!], 1),
      ),
    ...(shape.extra ?? []).map((extra) => facet(extra.tone, extra.points, 2)),
  ];
}

function channels(hex: string): [number, number, number] {
  const digits = hex.replace("#", "");
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  return [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ];
}
const mix = (hex: string, toward: number, share: number) =>
  `#${channels(hex)
    .map((channel) =>
      Math.round(channel + (toward - channel) * share)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;

/** A color that has a hue: not missing, not a grey (white and black included), not near black. */
function hued(color: string | undefined): string | undefined {
  const valid = color && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color : undefined;
  if (!valid) return undefined;
  const [red, green, blue] = channels(valid);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  return max === min || (max <= 20 && max - min <= 4) ? undefined : valid;
}

/**
 * The colored koala's fur tones, from the agent's color: the tone is picked where each facet is
 * drawn (ear() and HEAD_TONES), never by recoloring a finished drawing, because on light fur
 * t1 and c1, t2 and c2 are the same color.
 */
function secondfireFurTones(
  color: string | undefined,
  fur: SecondfireFur,
): Record<SecondfireTone, string> {
  const base = hued(color) ?? SECONDFIRE_COLORLESS_FUR;
  const furColor = fur === "medio" ? mix(base, 0, SECONDFIRE_MEDIUM_FUR_DARKEN) : base;
  return Object.fromEntries(
    Object.entries(COLORED_TONES).map(([tone, [toward, share]]) => [
      tone,
      mix(furColor, toward, share),
    ]),
  ) as Record<SecondfireTone, string>;
}

/**
 * The nose carries the agent's color: 30% lighter at the top, 16% darker at the bottom.
 * A white, black or colorless agent is «bianco e nero»: a soft black nose.
 */
function secondfireNoseColors(color: string | undefined): { top: string; bottom: string } {
  const valid = hued(color);
  if (!valid) return { top: "#3A3A3A", bottom: "#000000" };
  return { top: mix(valid, 255, 0.3), bottom: mix(valid, 0, 0.16) };
}

/**
 * Everything a renderer needs, in drawing order: left ear, right ear, head, nose, eyes.
 * `color` is the agent's resolved palette color; `size` is the size on screen in pixels.
 * `colored` draws the koala of the app (Koala fork, 19 November 2026): fur in the agent's
 * color, dark nose. Without it the drawing is the white koala of the logo and the icons.
 */
export function secondfireDrawing(
  appearance: SecondfireAppearance = DEFAULT_SECONDFIRE_APPEARANCE,
  color?: string,
  size: number = SECONDFIRE_BARE_FROM,
  colored = false,
): SecondfireDrawing {
  // A value that skipped the API (a cached roster, an older client) may still be in the old format.
  const shown = convertSecondfireAppearance(appearance);
  const plain = size < SECONDFIRE_PLAIN_BELOW;
  const tones = colored ? secondfireFurTones(color, shown.fur) : SECONDFIRE_FUR_TONES[shown.fur];
  const nose = NOSES[shown.nose];
  const xs = nose.points.map(([x]) => x);
  const left = Math.min(...xs);
  const width = Math.max(...xs) - left;
  const top = Math.min(...nose.points.map(([, y]) => y));
  return {
    appearance: shown,
    leftEar: ear(EARS[shown.ears], "left", tones, plain),
    rightEar: ear(EARS[shown.ears], "right", tones, plain),
    head: HEAD_RIM.map((point, index) => ({
      points: polygon([HEAD_CENTER, point, HEAD_RIM[(index + 1) % HEAD_RIM.length]!]),
      fill: tones[HEAD_TONES[index]!],
      layer: 0,
    })),
    nose: {
      path: nose.path,
      ...(colored ? SECONDFIRE_DARK_NOSE : secondfireNoseColors(color)),
      ...(plain
        ? {}
        : {
            light: {
              cx: Math.round((left + width * 0.42) * 100) / 100,
              cy: Math.round((top + 4.2) * 100) / 100,
              rx: Math.round(width * 0.2 * 100) / 100,
              ry: 1.5,
              opacity: colored ? SECONDFIRE_DARK_NOSE_LIGHT : 0.38,
            },
          }),
    },
  };
}

/**
 * The same facets as a few paths: one per tone and layer, in drawing order. A roster with
 * many agents draws about a third of the elements this way, and looks the same.
 */
export function secondfireFacetPaths(
  facets: readonly SecondfireFacet[],
): { fill: string; d: string }[] {
  const paths = new Map<string, { fill: string; d: string; layer: number }>();
  for (const facet of facets) {
    const key = `${facet.layer}/${facet.fill}`;
    const outline = `${facet.points
      .split(" ")
      .map((point, index) => `${index === 0 ? "M" : "L"}${point.replace(",", " ")}`)
      .join("")}Z`;
    const path = paths.get(key);
    if (path) path.d += outline;
    else paths.set(key, { fill: facet.fill, d: outline, layer: facet.layer });
  }
  return [...paths.values()].sort((a, b) => a.layer - b.layer).map(({ fill, d }) => ({ fill, d }));
}
