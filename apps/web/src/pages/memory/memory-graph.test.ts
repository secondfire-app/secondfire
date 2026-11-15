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
it("keeps the most important label and never overlaps label rectangles", () => {
  const labels = placeMemoryLabels([
    { id: "selected", x: 30, y: 30, width: 80, priority: 10 },
    { id: "neighbor", x: 31, y: 31, width: 80, priority: 9 },
    { id: "free", x: 150, y: 150, width: 60, priority: 1 },
  ]);
  expect(labels.map((label) => label.id)).toEqual(["selected", "free"]);
});

it.each([2, 6, 42])("fits %s sheets without stretching any edge beyond 200 pixels", (count) => {
  const graph = layoutMemoryGraph(sheets(count));
  for (const size of [
    { width: 800, height: 700 },
    { width: 2200, height: 1400 },
  ]) {
    const view = fitMemoryGraph(graph, size);
    expect(view.scale).toBeLessThanOrEqual(1);
    for (const [a, b] of graph.edges)
      expect(
        Math.hypot(graph.nodes[a]!.x - graph.nodes[b]!.x, graph.nodes[a]!.y - graph.nodes[b]!.y) *
          view.scale,
      ).toBeLessThanOrEqual(200.001);
  }
});
it("keeps mandatory lesson labels without overlapping each other or the selected label", () => {
  const labels = placeMemoryLabels([
    { id: "chosen", x: 130, y: 130, width: 160, priority: 100, required: true },
    { id: "amministrazione/lezioni.md", x: 130, y: 130, width: 210, priority: 80, required: true },
    { id: "legale/lezioni.md", x: 130, y: 131, width: 160, priority: 80, required: true },
  ]);
  expect(labels.map((label) => label.id).sort()).toEqual([
    "amministrazione/lezioni.md",
    "chosen",
    "legale/lezioni.md",
  ]);
  for (let a = 0; a < labels.length; a++)
    for (let b = a + 1; b < labels.length; b++)
      expect(Math.abs(labels[a]!.y - labels[b]!.y)).toBeGreaterThanOrEqual(22);
});

it("recognizes lessons from the exact file name, not the title or a folder name", () => {
  expect(isMemoryLesson("amministrazione/lezioni.md")).toBe(true);
  expect(isMemoryLesson("legale/LEZIONI.md")).toBe(true);
  expect(isMemoryLesson("lezioni/note.md")).toBe(false);
  expect(isMemoryLesson("legale/altre-lezioni.md")).toBe(false);
});
