type Point = [number, number];
type Cubic = [number, number, number, number, number, number];
export type Contour = [Point, ...(Point | Cubic)[]];

function path(contour: Contour, scale: number) {
  const segments = contour.map((segment, i) => {
    const command = i === 0 ? "M" : segment.length === 2 ? "L" : "C";
    return command + segment.map((n) => Math.round(n * scale * 100) / 100).join(" ");
  });
  return `${segments.join("")}Z`;
}

// Keep the same centered gaze on all twelve silhouettes. Widen the bars on the 24 px grid.
function eyes(radius: number): Contour[] {
  const cap = (4 * radius) / 3;
  return [11.5, 20.5].map((x) => {
    const left = x - radius;
    const right = x + radius;
    return [
      [left, 16.3],
      [left, 16.3 - cap, right, 16.3 - cap, right, 16.3],
      [right, 18.1],
      [right, 18.1 + cap, left, 18.1 + cap, left, 18.1],
    ];
  });
}

const eyeContours = eyes(1.7);
const fullEyes = eyeContours.map((eye) => path(eye, 1)).join("");
const compactEyes = eyes(1.9)
  .map((eye) => path(eye, 0.75))
  .join("");

function face(body: Contour) {
  return {
    contours: { body, eyes: eyeContours },
    full: { units: 32, body: path(body, 1), eyes: fullEyes },
    compact: { units: 24, body: path(body, 0.75), eyes: compactEyes },
  };
}

// Drawings and saved colors refer to the same hues independently of picker order.
export const palette = {
  violet: "#9963FF",
  skyBlue: "#389BFF",
  emerald: "#00D582",
  tangerine: "#FF8029",
  graphite: "#98999F",
  cloudWhite: "#FAFBFF",
  sunYellow: "#FFCE21",
  lime: "#AAE52A",
  orchid: "#E555FF",
  coralRed: "#FF514D",
  hotPink: "#FF3096",
  turquoise: "#04D7DC",
} as const;

// Translation ids identify the original slots, even when the shape or hue changes.
export const flames = [
  {
    shapeLabel: { id: "secondfire.flame.calendar", message: "Rounded square" },
    colorLabel: { id: "secondfire.color.antique-rose", message: "Violet" },
    hex: palette.violet,
    ...face([
      [2.4, 14.8],
      [1, 10.1, 2.4, 7.3, 6.7, 5.7],
      [17.6, 2],
      [22.1, 0.5, 25.2, 1.9, 26.7, 6.4],
      [30, 17.6],
      [31.3, 22.3, 29.6, 25.4, 25.3, 26.7],
      [13.6, 30],
      [9, 31.3, 6.1, 29.4, 4.9, 25.3],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.accounting", message: "Circle" },
    colorLabel: { id: "secondfire.color.sage", message: "Sky blue" },
    hex: palette.skyBlue,
    ...face([
      [1.5, 16],
      [1.5, 8, 8, 1.5, 16, 1.5],
      [24, 1.5, 30.5, 8, 30.5, 16],
      [30.5, 24, 24, 30.5, 16, 30.5],
      [8, 30.5, 1.5, 24, 1.5, 16],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.clients", message: "Five-point star" },
    colorLabel: { id: "secondfire.color.mauve", message: "Emerald green" },
    hex: palette.emerald,
    ...face([
      [11.5, 5.4],
      [13.3, -0.4, 18.7, -0.4, 20.5, 5.4],
      [21.4, 8.3, 22.6, 9, 26.1, 9.2],
      [32.5, 9.6, 33.6, 14.4, 28.5, 18.1],
      [25.7, 20.1, 25.4, 21.4, 26.3, 24.6],
      [28.2, 31, 24, 33.2, 18.8, 29.3],
      [16.6, 27.7, 15.4, 27.7, 13.2, 29.3],
      [8, 33.2, 3.8, 31, 5.7, 24.6],
      [6.6, 21.4, 6.3, 20.1, 3.5, 18.1],
      [-1.6, 14.4, -0.5, 9.6, 5.9, 9.2],
      [9.4, 9, 10.6, 8.3, 11.5, 5.4],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.deadlines", message: "Rounded triangle" },
    colorLabel: { id: "secondfire.color.terracotta", message: "Tangerine" },
    hex: palette.tangerine,
    ...face([
      [7.6, 6.6],
      [9.7, 0.9, 13.9, 0.1, 18.4, 4.1],
      [22.3, 7.6, 26.4, 12.1, 29.3, 16.8],
      [32.5, 22, 30.8, 25.5, 25.2, 27.2],
      [19.4, 29, 13.4, 30, 7.9, 30],
      [2.7, 30, 0.8, 26.9, 1.9, 21.8],
      [3, 16.7, 5.4, 11.6, 7.6, 6.6],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.contracts", message: "Arch" },
    colorLabel: { id: "secondfire.color.lavender", message: "Graphite gray" },
    hex: palette.graphite,
    ...face([
      [2.6, 24.2],
      [2.2, 17.1, 1.5, 3.4, 13.2, 1.9],
      [24.9, 0.4, 28.6, 13.5, 30.1, 21.6],
      [30.9, 25.9, 29.1, 27.7, 25, 28.2],
      [9.5, 30.1],
      [5.1, 30.6, 2.8, 28.9, 2.6, 24.2],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.archive", message: "Cloud" },
    colorLabel: { id: "secondfire.color.denim", message: "White" },
    hex: palette.cloudWhite,
    ...face([
      [1, 20.9],
      [0.2, 16.4, 2.1, 12.9, 5.9, 11.1],
      [5.8, 5.5, 11.2, 1.6, 16.5, 4.7],
      [23, 0.9, 29.6, 5.7, 28.2, 12.6],
      [33.9, 17.8, 30.6, 26.3, 24, 26.7],
      [11.4, 28.6],
      [5.4, 29.5, 1.9, 25.9, 1, 20.9],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.mail", message: "Four-point star" },
    colorLabel: { id: "secondfire.color.ochre", message: "Sun yellow" },
    hex: palette.sunYellow,
    ...face([
      [9.1, 9],
      [11.2, 5, 10.3, 1.7, 13.7, 1.1],
      [17.1, 0.5, 18.3, 5, 22.1, 7.5],
      [25.9, 10, 30.6, 9.4, 31, 13.3],
      [31.4, 17.2, 26.6, 18.3, 24.2, 22.1],
      [21.8, 25.9, 22, 30.2, 18.5, 30.9],
      [15, 31.6, 13.6, 27.2, 9.8, 24.8],
      [6, 22.4, 1.4, 22.3, 1, 18.8],
      [0.6, 15.3, 7, 13, 9.1, 9],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.purchasing", message: "Bean" },
    colorLabel: { id: "secondfire.color.olive", message: "Lime" },
    hex: palette.lime,
    ...face([
      [3.4, 16.8],
      [0.5, 8.6, 4.7, 1.5, 12.2, 1.5],
      [21.8, 1.5, 30.6, 13.4, 29.2, 21.3],
      [27.9, 29.1, 19.6, 33.7, 12.2, 28.6],
      [7.7, 25.5, 6.1, 24.5, 3.4, 16.8],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.quotes", message: "Drop" },
    // The petrol key labels orchid in the picker. Saved petrol resolves to turquoise.
    colorLabel: { id: "secondfire.color.petrol", message: "Orchid" },
    hex: palette.orchid,
    ...face([
      [2.1, 18.4],
      [2, 10.1, 13.1, 4.4, 21.7, 1.8],
      [25, 0.8, 27.1, 2.2, 27.9, 5.4],
      [30.2, 14.5, 32.2, 24.1, 23.7, 28.7],
      [15.2, 33.3, 2.2, 28.7, 2.1, 18.4],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.staff", message: "Flower" },
    colorLabel: { id: "secondfire.color.heather", message: "Coral red" },
    hex: palette.coralRed,
    ...face([
      [6.1, 9.2],
      [5.4, 2.1, 14.2, -2.3, 18.6, 4.5],
      [24.8, 0.1, 32, 6.6, 28.5, 13.2],
      [35.1, 17.8, 30, 26.5, 23.6, 24.9],
      [23.3, 32, 13.4, 33.6, 10.8, 26.9],
      [3.8, 29.7, -1.5, 21.8, 3.8, 16.8],
      [0.3, 14.9, 1.7, 10.3, 6.1, 9.2],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.projects", message: "Vertical capsule" },
    // The slate key labels hot pink in the picker. Saved slate resolves to graphite.
    colorLabel: { id: "secondfire.color.slate", message: "Hot pink" },
    hex: palette.hotPink,
    ...face([
      [6, 10.8],
      [6, 5.3, 10.5, 0.8, 16, 0.8],
      [21.5, 0.8, 26, 5.3, 26, 10.8],
      [26, 21.2],
      [26, 26.7, 21.5, 31.2, 16, 31.2],
      [10.5, 31.2, 6, 26.7, 6, 21.2],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.support", message: "Rounded plus sign" },
    colorLabel: { id: "secondfire.color.jade", message: "Turquoise" },
    hex: palette.turquoise,
    ...face([
      [9.9, 9.6],
      [7.5, 1.5, 19.2, -2.4, 22.2, 5.9],
      [22.7, 7.5],
      [24.2, 7.1],
      [32.1, 4.9, 34.5, 17.2, 26.3, 19.3],
      [24.6, 19.8],
      [25, 21.4],
      [27.3, 29.7, 15.6, 34, 12.7, 25.3],
      [12.1, 23.5],
      [9.9, 24.1],
      [1.4, 26.5, -2.4, 14.2, 6.4, 11.2],
      [10, 10],
    ]),
  },
] as const;
