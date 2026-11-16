import type { MemorySheet } from "@rakazo/contracts";
import { expect, it } from "vitest";
import {
  fitMemoryGraph,
  isMemoryLesson,
  layoutMemoryGraph,
  memoryNeighbors,
  placeMemoryLabels,
} from "./memory-graph";

function sheets(count: number): MemorySheet[] {
  return Array.from({ length: count }, (_, i) => ({
    path: `agente-${i % 3}/${i}.md`,
    folder: `agente-${i % 3}`,
    agentName: `Agente-${i % 3}`,
    title: `Foglio ${i}`,
    description: "Inventato",
    saidBy: null,
    saidAt: null,
    updatedAt: "2026-11-15",
    revision: "1",
    color: "#8A8A8A",
    links: i ? [`agente-${(i - 1) % 3}/${i - 1}.md`] : [],
  }));
}
it("lays out 300 sheets deterministically with finite positions and one undirected edge per link", () => {
  const input = sheets(300);
  input[0]!.links = [input[1]!.path, input[1]!.path, "missing.md"];
  const first = layoutMemoryGraph(input);
  expect(layoutMemoryGraph([...input].reverse())).toEqual(first);
  expect(first.nodes).toHaveLength(300);
  expect(first.edges).toHaveLength(299);
  expect(first.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(
    true,
  );
  expect(new Set(first.nodes.map((node) => `${node.x},${node.y}`)).size).toBe(300);
});
it("combines incoming and outgoing neighbors without duplicates", () => {
  const input = sheets(3);
  input[1]!.links.push(input[2]!.path);
  expect(memoryNeighbors(input, input[1]!.path).map((sheet) => sheet.path)).toEqual([
    input[0]!.path,
    input[2]!.path,
  ]);
});
function sevenSheets() {
  const input = sheets(7);
  const folders = [
    "amministrazione",
    "amministrazione",
    "amministrazione",
    "legale",
    "legale",
    "manager",
    "manager",
  ];
  for (let i = 0; i < input.length; i++) {
    input[i]!.folder = folders[i]!;
    input[i]!.path = `${folders[i]}/${i}.md`;
  }
  const links = [[1, 2, 3], [2], [5], [4], [5], [6], []];
  for (let i = 0; i < input.length; i++)
    input[i]!.links = links[i]!.map((index) => input[index]!.path);
  return input;
}
it("fits seven sheets with 80–110px local edges, cross-agent edges up to 260px and 60px separation", () => {
  const graph = layoutMemoryGraph(sevenSheets());
  for (const size of [
    { width: 752, height: 986 },
    { width: 1124, height: 986 },
  ]) {
    const { scale } = fitMemoryGraph(graph, size);
    for (const [a, b] of graph.edges) {
      const from = graph.nodes[a]!,
        to = graph.nodes[b]!;
      const length = Math.hypot(from.x - to.x, from.y - to.y) * scale;
      if (from.sheet.folder === to.sheet.folder) {
        expect(length).toBeGreaterThanOrEqual(80);
        expect(length).toBeLessThanOrEqual(110);
      } else expect(length).toBeLessThanOrEqual(260);
    }
    for (let a = 0; a < graph.nodes.length; a++)
      for (let b = a + 1; b < graph.nodes.length; b++)
        expect(
          Math.hypot(graph.nodes[a]!.x - graph.nodes[b]!.x, graph.nodes[a]!.y - graph.nodes[b]!.y) *
            scale,
        ).toBeGreaterThanOrEqual(60);
  }
});
it.each([150, 300])("keeps all %s points inside the fitted area", (count) => {
  const graph = layoutMemoryGraph(sheets(count));
  const size = { width: 752, height: 986 };
  const view = fitMemoryGraph(graph, size);
  for (const node of graph.nodes) {
    expect(node.x * view.scale + view.x).toBeGreaterThan(0);
    expect(node.x * view.scale + view.x).toBeLessThan(size.width);
    expect(node.y * view.scale + view.y).toBeGreaterThan(0);
    expect(node.y * view.scale + view.y).toBeLessThan(size.height);
  }
});
const label = {
  id: "own",
  x: 200,
  y: 200,
  radius: 10,
  width: 100,
  height: 12,
  ascent: 9,
  priority: 100,
  required: true,
};
const own = { x: 200, y: 200, radius: 10 };
const blockers = [
  { x: 200, y: 222, radius: 5 },
  { x: 200, y: 178, radius: 5 },
  { x: 267, y: 200, radius: 5 },
  { x: 133, y: 200, radius: 5 },
];
it.each(["below", "above", "right", "left"])(
  "tries %s at the requested distance before later positions",
  (position) => {
    const order = ["below", "above", "right", "left"];
    const points = [own, ...blockers.slice(0, order.indexOf(position))];
    const placed = placeMemoryLabels([label], points, { width: 500, height: 500 });
    expect(placed).toHaveLength(1);
    const result = placed[0]!;
    expect(result.position).toBe(position);
    if (position === "below") expect(result.top - own.y - own.radius).toBe(6);
    if (position === "above") expect(own.y - own.radius - result.top - result.height).toBe(6);
    if (position === "right") expect(result.left - own.x - own.radius).toBe(6);
    if (position === "left") expect(own.x - own.radius - result.left - result.width).toBe(6);
    for (const point of points) {
      const dx = Math.max(result.left - point.x, 0, point.x - result.left - result.width);
      const dy = Math.max(result.top - point.y, 0, point.y - result.top - result.height);
      expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(point.radius + 3);
    }
  },
);
it("tries diagonals only after the four cardinal positions and never stacks a label far below", () => {
  const points = [own, ...blockers];
  const placed = placeMemoryLabels([label], points, { width: 500, height: 500 });
  expect(placed).toHaveLength(1);
  expect(placed[0]!.position).toBe("below-right");
  expect(placed[0]!.top - own.y).toBeLessThan(20);
});
it("moves a mandatory label to another nearby slot when an earlier label occupies the first slot", () => {
  const first = { ...label, id: "selected", width: 40 };
  const second = { ...label, id: "lesson", x: 245, priority: 80 };
  const placed = placeMemoryLabels([first, second], [own, { ...own, x: 245 }], {
    width: 500,
    height: 500,
  });
  expect(placed.map((item) => item.id)).toEqual(["selected", "lesson"]);
  expect(placed[0]!.position).toBe("below");
  expect(placed[1]!.position).toBe("above");
});
it("omits a label if all nearby slots touch points instead of covering a point", () => {
  const points = Array.from({ length: 400 }, (_, i) => ({
    x: (i % 20) * 20,
    y: Math.floor(i / 20) * 20,
    radius: 10,
  }));
  expect(placeMemoryLabels([label], points, { width: 400, height: 400 })).toEqual([]);
});

it("recognizes lessons from the exact file name, not the title or a folder name", () => {
  expect(isMemoryLesson("amministrazione/lezioni.md")).toBe(true);
  expect(isMemoryLesson("legale/LEZIONI.md")).toBe(true);
  expect(isMemoryLesson("lezioni/note.md")).toBe(false);
  expect(isMemoryLesson("legale/altre-lezioni.md")).toBe(false);
});

function denseObstacles(points: { x: number; y: number; radius: number }[]) {
  return [
    ...points,
    ...Array.from({ length: 300 - points.length }, (_, i) => ({
      x: 1000 + i * 20,
      y: 1000,
      radius: 3,
    })),
  ];
}
it("prioritizes lesson names over the selected name on dense maps", () => {
  const lesson = { ...label, id: "legale/lezioni.md", priority: 80 };
  const selected = { ...label, id: "selected", priority: 100 };
  const placed = placeMemoryLabels([selected, lesson], denseObstacles([own]), {
    width: 500,
    height: 500,
  });
  expect(placed.map((item) => [item.id, item.position])).toEqual([
    [lesson.id, "below"],
    [selected.id, "above"],
  ]);
});
it("tries increasing distances up to 24px only for lessons on dense maps", () => {
  const lesson = { ...label, id: "legale/lezioni.md" };
  const points = denseObstacles([{ ...own, radius: 27 }]);
  const placed = placeMemoryLabels([lesson], points, { width: 500, height: 500 });
  expect(placed).toHaveLength(1);
  expect(placed[0]!.position).toBe("below");
  expect(placed[0]!.top - own.y - own.radius).toBe(20);
  expect(placeMemoryLabels([label], points, { width: 500, height: 500 })).toEqual([]);
});
it("hides a dense-map lesson when all eight slots up to 24px contain points", () => {
  const lesson = { ...label, id: "legale/lezioni.md" };
  const points = Array.from({ length: 400 }, (_, i) => ({
    x: (i % 20) * 20,
    y: Math.floor(i / 20) * 20,
    radius: 10,
  }));
  const placed = placeMemoryLabels([lesson], points, { width: 400, height: 400 });
  expect(placed).toEqual([]);
});
it("shows lesson names among 300 sheets only when clear of every point", () => {
  const input = sheets(300);
  const replacements = new Map(
    input.slice(0, 3).map((sheet) => [sheet.path, `${sheet.folder}/lezioni.md`]),
  );
  for (const sheet of input) {
    sheet.path = replacements.get(sheet.path) ?? sheet.path;
    sheet.links = sheet.links.map((link) => replacements.get(link) ?? link);
  }
  const graph = layoutMemoryGraph(input);
  const size = { width: 752, height: 986 };
  const view = fitMemoryGraph(graph, size);
  const points = graph.nodes.map((node) => ({
    x: node.x * view.scale + view.x,
    y: node.y * view.scale + view.y,
    radius: 2.6 + 0.95 * Math.sqrt(node.degree),
  }));
  const candidates = graph.nodes.flatMap((node, i) =>
    isMemoryLesson(node.sheet.path)
      ? [{ ...label, ...points[i]!, id: node.sheet.path, width: 180 }]
      : [],
  );
  for (const result of placeMemoryLabels(candidates, points, size)) {
    for (const point of points) {
      const dx = Math.max(result.left - point.x, 0, point.x - result.left - result.width);
      const dy = Math.max(result.top - point.y, 0, point.y - result.top - result.height);
      expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(point.radius + 3);
    }
  }
});

const crowdedPoints = () =>
  Array.from({ length: 400 }, (_, i) => ({
    x: (i % 20) * 20,
    y: Math.floor(i / 20) * 20,
    radius: 5,
  }));
it("lets a search name cover dimmed points while avoiding every lit point", () => {
  const highlighted = [
    { x: 200, y: 220, radius: 8, highlighted: true },
    { x: 200, y: 180, radius: 8, highlighted: true },
  ];
  const placed = placeMemoryLabels(
    [{ ...label, id: "legale/client.md", allowDimmedPoints: true }],
    [...crowdedPoints(), ...highlighted],
    { width: 400, height: 400 },
  );
  expect(placed).toHaveLength(1);
  const result = placed[0]!;
  expect(result.position).toBe("right");
  for (const point of highlighted) {
    const dx = Math.max(result.left - point.x, 0, point.x - result.left - result.width);
    const dy = Math.max(result.top - point.y, 0, point.y - result.top - result.height);
    expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(point.radius + 3);
  }
});
it("never overlaps another search name across dimmed points", () => {
  const placed = placeMemoryLabels(
    ["amministrazione", "legale"].map((folder) => ({
      ...label,
      id: `${folder}/client.md`,
      allowDimmedPoints: true,
    })),
    crowdedPoints(),
    { width: 400, height: 400 },
  );
  expect(placed).toHaveLength(2);
  expect(placed.map((item) => item.position)).toEqual(["below", "above"]);
  expect(placed[1]!.top + placed[1]!.height + 4).toBeLessThanOrEqual(placed[0]!.top);
});
it("hides a search name when all eight positions cover lit points", () => {
  const placed = placeMemoryLabels(
    [{ ...label, id: "legale/client.md", allowDimmedPoints: true }],
    crowdedPoints().map((point) => ({ ...point, highlighted: true })),
    { width: 400, height: 400 },
  );
  expect(placed).toEqual([]);
});

it.each([
  "below",
  "above",
  "right",
  "left",
  "below-right",
  "above-right",
  "below-left",
  "above-left",
])("places found names in order, choosing %s before later free positions", (position) => {
  const order = [
    "below",
    "above",
    "right",
    "left",
    "below-right",
    "above-right",
    "below-left",
    "above-left",
  ];
  const obstacles = [
    ...blockers,
    { x: 300, y: 222, radius: 5 },
    { x: 300, y: 178, radius: 5 },
    { x: 100, y: 222, radius: 5 },
    { x: 100, y: 178, radius: 5 },
  ];
  const points = [
    ...crowdedPoints(),
    ...[own, ...obstacles.slice(0, order.indexOf(position))].map((point) => ({
      ...point,
      highlighted: true,
    })),
  ];
  const placed = placeMemoryLabels([{ ...label, allowDimmedPoints: true }], points, {
    width: 500,
    height: 500,
  });
  expect(placed).toHaveLength(1);
  expect(placed[0]!.position).toBe(position);
});
it("keeps eight pixels between names on the same line", () => {
  const placed = placeMemoryLabels(
    [
      { ...label, width: 40 },
      { ...label, id: "second", x: 246, width: 40 },
    ],
    [own, { ...own, x: 246 }],
    { width: 500, height: 500 },
  );
  expect(placed).toHaveLength(2);
  expect(placed[1]!.position).toBe("above");
});
