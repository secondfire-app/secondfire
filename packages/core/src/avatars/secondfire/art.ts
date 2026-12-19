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

// Keep the same centered gaze on all twelve silhouettes. Widen the ovals on the 24 px grid.
function eyes(radiusX: number, radiusY: number): Contour[] {
  const cap = (4 * radiusY) / 3;
  return [12, 20].map((x) => {
    const left = x - radiusX;
    const right = x + radiusX;
    return [
      [left, 16],
      [left, 16 - cap, right, 16 - cap, right, 16],
      [right, 16 + cap, left, 16 + cap, left, 16],
    ];
  });
}

const eyeContours = eyes(1.8, 2.3);
const fullEyes = eyeContours.map((eye) => path(eye, 1)).join("");
const compactEyes = eyes(2.1, 2.6)
  .map((eye) => path(eye, 0.75))
  .join("");

function face(body: Contour) {
  return {
    contours: { body, eyes: eyeContours },
    full: { units: 32, body: path(body, 1), eyes: fullEyes },
    compact: { units: 24, body: path(body, 0.75), eyes: compactEyes },
  };
}

// Drawings and saved colors refer to the same swatches independently of picker order.
// Keep the persisted hex keys stable when changing the displayed fills.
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
    fill: "#9480C2",
    ...face([
      [16, 2],
      [26.8, 2, 30, 5.2, 30, 16],
      [30, 26.8, 26.8, 30, 16, 30],
      [5.2, 30, 2, 26.8, 2, 16],
      [2, 5.2, 5.2, 2, 16, 2],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.accounting", message: "Pebble" },
    colorLabel: { id: "secondfire.color.sage", message: "Sky blue" },
    hex: palette.skyBlue,
    fill: "#548DC7",
    ...face([
      [2, 18.3],
      [2, 9.5, 10.2, 2.4, 19, 2.4],
      [25.6, 2.4, 30.2, 7.2, 30.2, 14.2],
      [30.2, 23.2, 22.4, 29.7, 13.7, 29.7],
      [6.4, 29.7, 2, 25.4, 2, 18.3],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.clients", message: "Five-lobed blob" },
    colorLabel: { id: "secondfire.color.mauve", message: "Teal" },
    hex: palette.emerald,
    fill: "#419B8E",
    ...face([
      [16, 1.5],
      [19.9, 1.5, 22.7, 4.2, 23.8, 7.2],
      [31.9, 8.2, 33.2, 18.1, 27.1, 22.1],
      [27.2, 29.9, 19.5, 32.6, 14.6, 28],
      [7.5, 31.9, 1.1, 26.9, 3.8, 19.5],
      [-1.4, 13.7, 2.1, 5.8, 9.2, 6.3],
      [10.4, 3.4, 12.7, 1.5, 16, 1.5],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.deadlines", message: "Rounded triangle" },
    colorLabel: { id: "secondfire.color.terracotta", message: "Dusty rose" },
    hex: palette.tangerine,
    fill: "#BB7695",
    ...face([
      [16, 2.2],
      [21.5, 2.2, 30.7, 17, 30.7, 22.8],
      [30.7, 28.2, 25.4, 29.2, 16, 29.2],
      [6.6, 29.2, 1.3, 28.2, 1.3, 22.8],
      [1.3, 17, 10.5, 2.2, 16, 2.2],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.contracts", message: "Arch" },
    colorLabel: { id: "secondfire.color.lavender", message: "Slate blue" },
    hex: palette.graphite,
    fill: "#768EA5",
    ...face([
      [3.1, 24.3],
      [3.1, 15.2],
      [3.1, 7.6, 8.6, 1.8, 16, 1.8],
      [23.4, 1.8, 28.9, 7.6, 28.9, 15.2],
      [28.9, 24.3],
      [28.9, 28.2, 27.3, 29.7, 23.5, 29.7],
      [8.5, 29.7],
      [4.7, 29.7, 3.1, 28.2, 3.1, 24.3],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.archive", message: "Cloud" },
    colorLabel: { id: "secondfire.color.denim", message: "Ice blue" },
    hex: palette.cloudWhite,
    fill: "#DEEAF2",
    ...face([
      [10.1, 27.9],
      [4.4, 27.9, 1.2, 24.4, 1.2, 19.7],
      [1.2, 15.9, 3.2, 13, 6.3, 11.8],
      [6.9, 6.6, 10.5, 3.1, 15.8, 3.1],
      [19.8, 3.1, 22.9, 5.4, 24, 9],
      [28, 9.9, 30.8, 13.3, 30.8, 18.4],
      [30.8, 24.3, 27, 27.9, 21.5, 27.9],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.mail", message: "Rounded diamond" },
    colorLabel: { id: "secondfire.color.ochre", message: "Periwinkle" },
    hex: palette.sunYellow,
    fill: "#7886C4",
    ...face([
      [16, 1],
      [19.6, 1, 22.2, 4.4, 26.4, 8.9],
      [29, 11.7, 31, 13.6, 31, 16],
      [31, 18.4, 29, 20.3, 26.4, 23.1],
      [22.2, 27.6, 19.6, 31, 16, 31],
      [12.4, 31, 9.8, 27.6, 5.6, 23.1],
      [3, 20.3, 1, 18.4, 1, 16],
      [1, 13.6, 3, 11.7, 5.6, 8.9],
      [9.8, 4.4, 12.4, 1, 16, 1],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.purchasing", message: "Bean" },
    colorLabel: { id: "secondfire.color.olive", message: "Sage green" },
    hex: palette.lime,
    fill: "#69987E",
    ...face([
      [2, 13.3],
      [2, 5.8, 7, 1.7, 12.9, 1.7],
      [20.7, 1.7, 20.1, 8.2, 25.2, 11],
      [32.9, 15.2, 31.8, 29.8, 20.7, 30.2],
      [10, 30.6, 2, 23.5, 2, 13.3],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.quotes", message: "Drop" },
    // The petrol key labels orchid in the picker. Saved petrol resolves to turquoise.
    colorLabel: { id: "secondfire.color.petrol", message: "Orchid" },
    hex: palette.orchid,
    fill: "#AE79B5",
    ...face([
      [2.6, 18.8],
      [2.6, 10.4, 12.2, 4.2, 24.3, 1.9],
      [26.6, 1.5, 27.7, 2.4, 28.1, 4.9],
      [30.1, 17, 28.8, 30.2, 15.6, 30.2],
      [8, 30.2, 2.6, 25.5, 2.6, 18.8],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.staff", message: "Clover" },
    colorLabel: { id: "secondfire.color.heather", message: "Coral pink" },
    hex: palette.coralRed,
    fill: "#C57580",
    ...face([
      [16, 5.1],
      [24, -2.5, 34.4, 7.5, 27, 16],
      [34.4, 24.5, 24, 34.5, 16, 26.9],
      [8, 34.5, -2.4, 24.5, 5, 16],
      [-2.4, 7.5, 8, -2.5, 16, 5.1],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.projects", message: "Vertical capsule" },
    // The slate key labels the hot pink slot in the picker. Saved slate resolves to graphite.
    colorLabel: { id: "secondfire.color.slate", message: "Pink" },
    hex: palette.hotPink,
    fill: "#C16FA7",
    ...face([
      [16, 1.1],
      [22.5, 1.1, 26.8, 5.8, 26.8, 12.7],
      [26.8, 19.3],
      [26.8, 26.2, 22.5, 30.9, 16, 30.9],
      [9.5, 30.9, 5.2, 26.2, 5.2, 19.3],
      [5.2, 12.7],
      [5.2, 5.8, 9.5, 1.1, 16, 1.1],
    ]),
  },
  {
    shapeLabel: { id: "secondfire.flame.support", message: "Slanted lozenge" },
    colorLabel: { id: "secondfire.color.jade", message: "Cyan" },
    hex: palette.turquoise,
    fill: "#4097B0",
    ...face([
      [12.7, 4],
      [23.7, 4],
      [29.5, 4, 32.2, 7.8, 30.2, 13.1],
      [26.9, 22.2],
      [25.5, 26.2, 23.2, 28, 19.3, 28],
      [8.3, 28],
      [2.5, 28, -0.2, 24.2, 1.8, 18.9],
      [5.1, 9.8],
      [6.5, 5.8, 8.8, 4, 12.7, 4],
    ]),
  },
] as const;
