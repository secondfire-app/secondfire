type Point = [number, number];
type Cubic = [number, number, number, number, number, number];
export type Contour = [Point, ...(Point | Cubic)[]];

// Both sizes share one outline. Give the dashes extra weight in the 24 px drawing.
function dash(x: number, y: number, scale: number): Contour {
  const point = (dx: number, dy: number): Point => [x + dx * scale, y + dy * scale];
  return [
    point(-2.1, -1.3),
    [...point(-2.8, -3.3), ...point(0.2, -4.3), ...point(0.9, -2.3)],
    point(2.1, 1.3),
    [...point(2.8, 3.3), ...point(-0.2, 4.3), ...point(-0.9, 2.3)],
  ];
}

function path(contour: Contour, scale: number) {
  const segments = contour.map((segment, i) => {
    const command = i === 0 ? "M" : segment.length === 2 ? "L" : "C";
    return command + segment.map((n) => Math.round(n * scale * 100) / 100).join(" ");
  });
  return `${segments.join("")}Z`;
}

function face(body: Contour, x: number, y: number) {
  const pair = (weight: number) => [dash(x, y, weight), dash(x + 7, y - 2.3, weight)];
  const eyes = pair(1);
  return {
    contours: { body, eyes },
    full: { units: 32, body: path(body, 1), eyes: eyes.map((eye) => path(eye, 1)).join("") },
    compact: {
      units: 24,
      body: path(body, 0.75),
      eyes: pair(1.1)
        .map((eye) => path(eye, 0.75))
        .join(""),
    },
  };
}

// The role and color keys identify the original slots in the picker.
export const flames = [
  {
    shapeLabel: { id: "secondfire.flame.calendar", message: "Calendar" },
    colorLabel: { id: "secondfire.color.antique-rose", message: "Hot pink" },
    previousHex: "#AC5F70",
    hex: "#FF3096",
    ...face(
      [
        [2.4, 14.8],
        [1, 10.1, 2.4, 7.3, 6.7, 5.7],
        [17.6, 2],
        [22.1, 0.5, 25.2, 1.9, 26.7, 6.4],
        [30, 17.6],
        [31.3, 22.3, 29.6, 25.4, 25.3, 26.7],
        [13.6, 30],
        [9, 31.3, 6.1, 29.4, 4.9, 25.3],
      ],
      14,
      14.5,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.accounting", message: "Accounting" },
    colorLabel: { id: "secondfire.color.sage", message: "Emerald green" },
    previousHex: "#557E6E",
    hex: "#00D582",
    ...face(
      [
        [1.4, 18],
        [1.4, 8.6, 8.2, 1.6, 17.3, 1.6],
        [25.2, 1.6, 30.7, 7.9, 30.7, 15.8],
        [30.7, 24.7, 23.1, 30.5, 14.2, 30.5],
        [6.8, 30.5, 1.4, 25.5, 1.4, 18],
      ],
      16.5,
      13.5,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.clients", message: "Clients" },
    colorLabel: { id: "secondfire.color.mauve", message: "Violet" },
    previousHex: "#886C93",
    hex: "#9963FF",
    ...face(
      [
        [9.6, 6.3],
        [10.5, 0, 14.2, -1.1, 17.5, 4.2],
        [19.2, 6.9, 20.2, 6.3, 23.6, 4.8],
        [28.2, 2.9, 30, 5.4, 27.8, 10.5],
        [26.5, 13.4, 26.9, 14, 29.2, 15.8],
        [33.7, 19.3, 31.4, 22.4, 26.6, 22.5],
        [23.9, 22.6, 23.1, 23.5, 22.9, 26.3],
        [22.5, 32, 18.7, 33.2, 15.4, 28.1],
        [13.8, 25.6, 12.7, 25.5, 9.9, 27.1],
        [4.6, 30.2, 2.2, 27.1, 4.4, 22],
        [5.5, 19.3, 5.5, 18.2, 3.1, 16.4],
        [-1.6, 12.8, 0, 9.4, 5.2, 9.5],
        [8.6, 9.6, 9.2, 9.1, 9.6, 6.3],
      ],
      13.8,
      16.5,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.deadlines", message: "Deadlines" },
    colorLabel: { id: "secondfire.color.terracotta", message: "Tangerine" },
    previousHex: "#9E6864",
    hex: "#FF8029",
    ...face(
      [
        [7.6, 6.6],
        [9.7, 0.9, 13.9, 0.1, 18.4, 4.1],
        [22.3, 7.6, 26.4, 12.1, 29.3, 16.8],
        [32.5, 22, 30.8, 25.5, 25.2, 27.2],
        [19.4, 29, 13.4, 30, 7.9, 30],
        [2.7, 30, 0.8, 26.9, 1.9, 21.8],
        [3, 16.7, 5.4, 11.6, 7.6, 6.6],
      ],
      12.1,
      16.7,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.contracts", message: "Contracts" },
    colorLabel: { id: "secondfire.color.lavender", message: "Graphite gray" },
    previousHex: "#797291",
    hex: "#98999F",
    ...face(
      [
        [2.6, 24.2],
        [2.2, 17.1, 1.5, 3.4, 13.2, 1.9],
        [24.9, 0.4, 28.6, 13.5, 30.1, 21.6],
        [30.9, 25.9, 29.1, 27.7, 25, 28.2],
        [9.5, 30.1],
        [5.1, 30.6, 2.8, 28.9, 2.6, 24.2],
      ],
      13.8,
      14.7,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.archive", message: "Archive" },
    colorLabel: { id: "secondfire.color.denim", message: "Sky blue" },
    previousHex: "#58799A",
    hex: "#389BFF",
    ...face(
      [
        [1, 20.9],
        [0.2, 16.4, 2.1, 12.9, 5.9, 11.1],
        [5.8, 5.5, 11.2, 1.6, 16.5, 4.7],
        [23, 0.9, 29.6, 5.7, 28.2, 12.6],
        [33.9, 17.8, 30.6, 26.3, 24, 26.7],
        [11.4, 28.6],
        [5.4, 29.5, 1.9, 25.9, 1, 20.9],
      ],
      14.8,
      16.3,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.mail", message: "Mail" },
    colorLabel: { id: "secondfire.color.ochre", message: "Sun yellow" },
    previousHex: "#897440",
    hex: "#FFCE21",
    ...face(
      [
        [9.1, 9],
        [11.2, 5, 10.3, 1.7, 13.7, 1.1],
        [17.1, 0.5, 18.3, 5, 22.1, 7.5],
        [25.9, 10, 30.6, 9.4, 31, 13.3],
        [31.4, 17.2, 26.6, 18.3, 24.2, 22.1],
        [21.8, 25.9, 22, 30.2, 18.5, 30.9],
        [15, 31.6, 13.6, 27.2, 9.8, 24.8],
        [6, 22.4, 1.4, 22.3, 1, 18.8],
        [0.6, 15.3, 7, 13, 9.1, 9],
      ],
      13.4,
      16,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.purchasing", message: "Purchasing" },
    colorLabel: { id: "secondfire.color.olive", message: "Lime" },
    previousHex: "#697C52",
    hex: "#AAE52A",
    ...face(
      [
        [3.4, 16.8],
        [0.5, 8.6, 4.7, 1.5, 12.2, 1.5],
        [21.8, 1.5, 30.6, 13.4, 29.2, 21.3],
        [27.9, 29.1, 19.6, 33.7, 12.2, 28.6],
        [7.7, 25.5, 6.1, 24.5, 3.4, 16.8],
      ],
      11.5,
      13.1,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.quotes", message: "Quotes" },
    colorLabel: { id: "secondfire.color.petrol", message: "Orchid" },
    previousHex: "#437E89",
    hex: "#E555FF",
    ...face(
      [
        [2.1, 18.4],
        [2, 10.1, 13.1, 4.4, 21.7, 1.8],
        [25, 0.8, 27.1, 2.2, 27.9, 5.4],
        [30.2, 14.5, 32.2, 24.1, 23.7, 28.7],
        [15.2, 33.3, 2.2, 28.7, 2.1, 18.4],
      ],
      15.8,
      15.3,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.staff", message: "Staff" },
    colorLabel: { id: "secondfire.color.heather", message: "Coral red" },
    previousHex: "#9B6680",
    hex: "#FF514D",
    ...face(
      [
        [6.1, 9.2],
        [5.4, 2.1, 14.2, -2.3, 18.6, 4.5],
        [24.8, 0.1, 32, 6.6, 28.5, 13.2],
        [35.1, 17.8, 30, 26.5, 23.6, 24.9],
        [23.3, 32, 13.4, 33.6, 10.8, 26.9],
        [3.8, 29.7, -1.5, 21.8, 3.8, 16.8],
        [0.3, 14.9, 1.7, 10.3, 6.1, 9.2],
      ],
      14.3,
      15.9,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.projects", message: "Projects" },
    colorLabel: { id: "secondfire.color.slate", message: "White" },
    previousHex: "#6C7782",
    hex: "#FFFFFF",
    ...face(
      [
        [1.3, 22.1],
        [-0.5, 16.4, 2.4, 10.2, 8.3, 8.1],
        [17.1, 5],
        [22.9, 3, 28.9, 5.9, 30.7, 11.6],
        [32.5, 17.3, 29.6, 23.5, 23.7, 25.6],
        [14.9, 28.7],
        [9.1, 30.7, 3.1, 27.8, 1.3, 22.1],
      ],
      16.1,
      14.5,
    ),
  },
  {
    shapeLabel: { id: "secondfire.flame.support", message: "Support" },
    colorLabel: { id: "secondfire.color.jade", message: "Turquoise" },
    previousHex: "#2C8374",
    hex: "#04D7DC",
    ...face(
      [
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
      ],
      13.5,
      16.3,
    ),
  },
] as const;
