import type { layoutMemoryGraph, MemoryLabelRect } from "./memory-graph";
import { isMemoryLesson } from "./memory-graph";

type Graph = ReturnType<typeof layoutMemoryGraph>;
export type MemoryView = { x: number; y: number; scale: number };
export type MemoryPoint = { x: number; y: number; radius: number };

export function memoryAppearance(graph: Graph) {
  const dense = graph.nodes.length > 45;
  const hubs = [...graph.nodes].sort(
    (a, b) => b.degree - a.degree || a.sheet.path.localeCompare(b.sheet.path),
  );
  return {
    clouds: graph.nodes.length <= 150,
    cloudRadius: dense ? 26 : 34,
    blur: dense ? 16 : 20,
    lineWidth: dense ? 0.8 : 1,
    halos: new Set(
      hubs
        .slice(0, Math.ceil(graph.nodes.length * 0.15))
        .filter((node) => node.degree >= 4)
        .map((node) => node.sheet.path),
    ),
    radius: (degree: number) => (dense ? 3 : 4.2) + (dense ? 1.25 : 1.6) * Math.sqrt(degree),
  };
}

export function memoryCurve(
  from: { x: number; y: number },
  to: { x: number; y: number },
  index: number,
) {
  const bend = index % 2 ? 0.1 : -0.1;
  return `M${from.x} ${from.y}Q${(from.x + to.x) / 2 - (to.y - from.y) * bend} ${(from.y + to.y) / 2 + (to.x - from.x) * bend} ${to.x} ${to.y}`;
}

export function memoryLabelPaths(
  graph: Graph,
  options: {
    zoom: number;
    selected: string | null;
    matches: Set<string> | null;
    folder: string | null;
  },
) {
  const { selected, matches, folder, zoom } = options;
  if (selected) {
    const paths = new Set([selected]);
    for (const [a, b] of graph.edges) {
      if (graph.nodes[a]!.sheet.path === selected) paths.add(graph.nodes[b]!.sheet.path);
      if (graph.nodes[b]!.sheet.path === selected) paths.add(graph.nodes[a]!.sheet.path);
    }
    return paths;
  }
  if (matches) return matches;
  const nodes = graph.nodes.filter((node) => folder === null || node.sheet.folder === folder);
  const top = new Set(
    [...nodes]
      .sort((a, b) => b.degree - a.degree || a.sheet.path.localeCompare(b.sheet.path))
      .slice(0, graph.nodes.length > 45 ? 5 : 8)
      .map((node) => node.sheet.path),
  );
  return new Set(
    nodes
      .filter(
        (node) =>
          nodes.length <= 10 ||
          zoom >= 1.6 ||
          isMemoryLesson(node.sheet.path) ||
          top.has(node.sheet.path),
      )
      .map((node) => node.sheet.path),
  );
}

export function nearestMemoryPoint(
  points: readonly MemoryPoint[],
  touch: { x: number; y: number },
) {
  let nearest = -1;
  let distance = Number.POSITIVE_INFINITY;
  points.forEach((point, index) => {
    const next = Math.hypot(point.x - touch.x, point.y - touch.y);
    if (next <= Math.max(22, point.radius + 5) && next < distance) {
      nearest = index;
      distance = next;
    }
  });
  return nearest;
}

/** Clamp to an actual node, not just the bounds: diagonal empty corners cannot strand the map. */
export function constrainMemoryView(
  view: MemoryView,
  points: readonly { x: number; y: number }[],
  size: { width: number; height: number },
  bottom = 124,
) {
  const area = {
    left: 22,
    right: size.width - 22,
    top: 62,
    bottom: Math.max(84, size.height - bottom),
  };
  let correction = { x: 0, y: 0 };
  let distance = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const x = point.x * view.scale + view.x,
      y = point.y * view.scale + view.y;
    const dx = Math.max(area.left, Math.min(area.right, x)) - x;
    const dy = Math.max(area.top, Math.min(area.bottom, y)) - y;
    if (!dx && !dy) return view;
    if (Math.hypot(dx, dy) < distance) {
      distance = Math.hypot(dx, dy);
      correction = { x: dx, y: dy };
    }
  }
  return { ...view, x: view.x + correction.x, y: view.y + correction.y };
}

export function placeMemoryAgents(
  groups: { id: string; width: number; points: MemoryPoint[] }[],
  points: (MemoryPoint & { highlighted?: boolean })[],
  size: { width: number; height: number },
  occupied: MemoryLabelRect[],
) {
  const placed: (MemoryLabelRect & { id: string })[] = [];
  for (const group of groups) {
    const visible = group.points.filter(
      (point) => point.x >= 0 && point.x <= size.width && point.y >= 62 && point.y <= size.height,
    );
    if (!visible.length) continue;
    const left = Math.max(8, Math.min(...group.points.map((point) => point.x)));
    const right = Math.min(size.width - 8, Math.max(...group.points.map((point) => point.x)));
    const top = Math.max(96, Math.min(...group.points.map((point) => point.y - point.radius)));
    const bottom = Math.min(
      size.height - 70,
      Math.max(...group.points.map((point) => point.y + point.radius)),
    );
    const width = group.width,
      height = 20,
      cx = (left + right) / 2,
      cy = (top + bottom) / 2;
    const slots = [
      [cx - width / 2, top - 30],
      [left, top - 30],
      [right - width, top - 30],
      [left - width - 14, cy - 10],
      [right + 14, cy - 10],
      [cx - width / 2, bottom + 14],
    ];
    for (const strict of [true, false]) {
      const slot = slots.find(([x, y]) => {
        if (x! < 6 || y! < 6 || x! + width > size.width - 6 || y! + height > size.height - 6)
          return false;
        if (
          [...occupied, ...placed].some(
            (rect) =>
              x! < rect.left + rect.width + 4 &&
              x! + width + 4 > rect.left &&
              y! < rect.top + rect.height + 4 &&
              y! + height + 4 > rect.top,
          )
        )
          return false;
        return !points.some(
          (point) =>
            (strict || point.highlighted) &&
            Math.hypot(
              Math.max(x! - point.x, 0, point.x - x! - width),
              Math.max(y! - point.y, 0, point.y - y! - height),
            ) <
              point.radius + 3,
        );
      });
      if (slot) {
        placed.push({ id: group.id, left: slot[0]!, top: slot[1]!, width, height });
        break;
      }
    }
  }
  return placed;
}
