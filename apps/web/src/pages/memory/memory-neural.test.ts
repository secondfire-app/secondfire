import type { MemorySheet } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { fitMemoryGraph, layoutMemoryGraph, placeMemoryLabels } from "./memory-graph";
import {
  constrainMemoryView,
  memoryAppearance,
  memoryLabelPaths,
  nearestMemoryPoint,
  placeMemoryAgents,
} from "./memory-neural";

function neuralSheets(count: number, agents = 3): MemorySheet[] {
  return Array.from({ length: count }, (_, index) => ({
    path: `agent-${index % agents}/${index < agents ? "lezioni" : index}.md`,
    folder: `agent-${index % agents}`,
    agentName: `Agent ${index % agents}`,
    title: index % 4 ? `Note ${index}` : `Cliente ${index}`,
    description: "Invented",
    saidBy: "Marta",
    saidAt: "2026-11-16",
    updatedAt: "2026-11-16",
    revision: "1",
    color: "#2A92FE",
    links: index >= agents ? [`agent-${index % agents}/lezioni.md`] : [],
  }));
}
it("keeps a clipped agent label above its visible group and below search", () => {
  const points = [
    { x: 50, y: -60, radius: 8 },
    { x: 200, y: 180, radius: 8 },
    { x: 300, y: 360, radius: 8 },
  ];
  const [label] = placeMemoryAgents(
    [{ id: "agent", width: 90, points }],
    points,
    { width: 393, height: 746 },
    [{ left: 8, top: 8, width: 377, height: 50 }],
  );
  expect(label?.top).toBe(66);
});
for (const width of [360, 393])
  for (const agents of [1, 3, 4, 8]) {
    it(`fits ${agents} staggered agent centers within ${width}px`, () => {
      const graph = layoutMemoryGraph(neuralSheets(agents * 8, agents), true);
      const view = fitMemoryGraph(graph, { width, height: 746 }, true);
      const centers = [...new Map(graph.nodes.map((node) => [node.sheet.folder, node])).values()];
      expect(new Set(centers.map((node) => node.cy)).size).toBe(
        agents <= 3 ? agents : Math.ceil(agents / 2),
      );
      for (const node of centers) {
        expect(node.cx * view.scale + view.x).toBeGreaterThanOrEqual(30);
        expect(node.cx * view.scale + view.x).toBeLessThanOrEqual(width - 30);
        expect(node.cy * view.scale + view.y).toBeGreaterThanOrEqual(116);
        expect(node.cy * view.scale + view.y).toBeLessThanOrEqual(622);
      }
      if (agents > 1) expect(centers[0]!.cx).not.toBe(centers[1]!.cx);
    });
  }
it("keeps one sheet centered and caps small map fit at 1.5", () => {
  const graph = layoutMemoryGraph(neuralSheets(1), true);
  const view = fitMemoryGraph(graph, { width: 393, height: 746 }, true);
  expect(graph.nodes[0]!.x * view.scale + view.x).toBeCloseTo(196.5);
  expect(view.scale).toBeLessThanOrEqual(1.5);
});
it.each([1, 1.6])("places eligible names without overlaps at zoom %s", (zoom) => {
  const graph = layoutMemoryGraph(neuralSheets(60), true);
  const eligible = memoryLabelPaths(graph, { zoom, selected: null, matches: null, folder: null });
  expect(eligible.size).toBe(zoom === 1 ? 5 : 60);
  const size = { width: 393, height: 746 };
  const fit = fitMemoryGraph(graph, size, true);
  const points = graph.nodes.map((node) => ({
    x: node.x * fit.scale * zoom + fit.x,
    y: node.y * fit.scale * zoom + fit.y,
    radius: 8,
    highlighted: true,
  }));
  const blocked = [
    { left: 0, top: 0, width: 393, height: 62 },
    { left: 0, top: 620, width: 393, height: 126 },
  ];
  const labels = placeMemoryLabels(
    graph.nodes.flatMap((node, i) =>
      eligible.has(node.sheet.path)
        ? [
            {
              ...points[i]!,
              id: node.sheet.path,
              width: 80,
              height: 15,
              ascent: 12,
              priority: node.degree,
            },
          ]
        : [],
    ),
    points,
    size,
    blocked,
  );
  expect(labels.length).toBeGreaterThan(0);
  for (const label of labels)
    for (const other of [...blocked, ...labels.filter((item) => item !== label)]) {
      expect(
        label.left < other.left + other.width &&
          label.left + label.width > other.left &&
          label.top < other.top + other.height &&
          label.top + label.height > other.top,
      ).toBe(false);
    }
});
it("disables clouds and breathing above 150 while retaining connected hubs", () => {
  const input = neuralSheets(151);
  expect(memoryAppearance(layoutMemoryGraph(input.slice(0, 150))).clouds).toBe(true);
  const style = memoryAppearance(layoutMemoryGraph(input));
  expect(style.clouds).toBe(false);
  expect(style.halos.size).toBeGreaterThan(0);
  expect(style.halos.size).toBeLessThanOrEqual(Math.ceil(151 * 0.15));
});
it("uses nearest 44px target, including where two targets overlap", () => {
  const points = [
    { x: 50, y: 50, radius: 5 },
    { x: 70, y: 50, radius: 5 },
  ];
  expect(nearestMemoryPoint(points, { x: 63, y: 50 })).toBe(1);
  expect(nearestMemoryPoint(points, { x: 29, y: 50 })).toBe(0);
  expect(nearestMemoryPoint(points, { x: 27, y: 50 })).toBe(-1);
});
it("constrains pan so at least one actual point stays in the visible area", () => {
  const points = [
    { x: -100, y: -100 },
    { x: 100, y: 100 },
  ];
  const view = constrainMemoryView({ x: 900, y: -900, scale: 1 }, points, {
    width: 393,
    height: 746,
  });
  expect(
    points.some(
      (point) =>
        point.x + view.x >= 22 &&
        point.x + view.x <= 371 &&
        point.y + view.y >= 62 &&
        point.y + view.y <= 622,
    ),
  ).toBe(true);
});
it("prioritizes selection and incoming neighbors; title search restricts label candidates", () => {
  const graph = layoutMemoryGraph(neuralSheets(12));
  const selected = "agent-0/lezioni.md";
  expect(
    [...memoryLabelPaths(graph, { zoom: 1, selected, matches: null, folder: null })].sort(),
  ).toEqual(["agent-0/3.md", "agent-0/6.md", "agent-0/9.md", selected].sort());
  const matches = new Set(["agent-1/4.md"]);
  expect([...memoryLabelPaths(graph, { zoom: 4, selected: null, matches, folder: null })]).toEqual([
    ...matches,
  ]);
});
