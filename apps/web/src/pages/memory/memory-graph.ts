import type { MemorySheet } from "@rakazo/contracts";

export function memoryNeighbors(sheets: readonly MemorySheet[], path: string) {
  const outgoing = new Set(sheets.find((sheet) => sheet.path === path)?.links);
  return sheets.filter(
    (sheet) => sheet.path !== path && (outgoing.has(sheet.path) || sheet.links.includes(path)),
  );
}

export function layoutMemoryGraph(sheets: readonly MemorySheet[]) {
  const ordered = [...sheets].sort((a, b) => a.path.localeCompare(b.path));
  const folders = [...new Set(ordered.map((sheet) => sheet.folder))].sort();
  const indices = new Map(ordered.map((sheet, index) => [sheet.path, index]));
  const keys = new Set<string>();
  const edges: [number, number][] = [];
  const degrees = ordered.map(() => 0);
  for (const [from, sheet] of ordered.entries())
    for (const link of sheet.links) {
      const to = indices.get(link);
      if (to === undefined || to === from) continue;
      const [a, b] = from < to ? [from, to] : [to, from];
      const key = `${a}:${b}`;
      if (keys.has(key)) continue;
      keys.add(key);
      edges.push([a!, b!]);
      degrees[a!]!++;
      degrees[b!]!++;
    }
  edges.sort(([a, b], [c, d]) => a - c || b - d);
  const largestGroup = Math.max(
    1,
    ...folders.map((folder) => ordered.filter((sheet) => sheet.folder === folder).length),
  );
  const spacing = Math.sqrt(largestGroup) * 36 + 100;
  const columns = Math.ceil(Math.sqrt(folders.length));
  const counts = new Map<string, number>();
  const nodes = ordered.map((sheet, index) => {
    const group = folders.indexOf(sheet.folder);
    const local = counts.get(sheet.folder) ?? 0;
    counts.set(sheet.folder, local + 1);
    const angle = local * 2.399963229728653;
    const radius = Math.sqrt(local) * 21;
    const cx = (group % columns) * spacing + (Math.floor(group / columns) % 2 ? spacing * 0.15 : 0);
    const cy = Math.floor(group / columns) * spacing * 0.85;
    return {
      sheet,
      degree: degrees[index]!,
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
      cx,
      cy,
    };
  });
  // A finite deterministic relaxation runs only when the document topology changes.
  // Larger collections keep the linear-time spiral; nothing simulates during interaction.
  if (nodes.length <= 400)
    for (let step = 0; step < 100; step++) {
      const forces = nodes.map((node) => ({
        x: (node.cx - node.x) * 0.006,
        y: (node.cy - node.y) * 0.006,
      }));
      for (let i = 0; i < nodes.length; i++)
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i]!,
            b = nodes[j]!;
          const dx = a.x - b.x || 0.01,
            dy = a.y - b.y || 0.01;
          const square = dx * dx + dy * dy + 1;
          const force = 380 / square / Math.sqrt(square);
          forces[i]!.x += dx * force;
          forces[i]!.y += dy * force;
          forces[j]!.x -= dx * force;
          forces[j]!.y -= dy * force;
        }
      for (const [i, j] of edges) {
        const a = nodes[i]!,
          b = nodes[j]!;
        if (a.sheet.folder !== b.sheet.folder) continue;
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        const force = ((distance - 55) * 0.008) / distance;
        forces[i]!.x += dx * force;
        forces[i]!.y += dy * force;
        forces[j]!.x -= dx * force;
        forces[j]!.y -= dy * force;
      }
      nodes.forEach((node, index) => {
        node.x += Math.max(-4, Math.min(4, forces[index]!.x));
        node.y += Math.max(-4, Math.min(4, forces[index]!.y));
      });
    }
  return { nodes, edges };
}

export function fitMemoryGraph(
  graph: ReturnType<typeof layoutMemoryGraph>,
  size: { width: number; height: number },
) {
  const xs = graph.nodes.map((node) => node.x),
    ys = graph.nodes.map((node) => node.y);
  const minX = Math.min(0, ...xs),
    maxX = Math.max(0, ...xs);
  const minY = Math.min(0, ...ys),
    maxY = Math.max(0, ...ys);
  const longestEdge = Math.max(
    1,
    ...graph.edges.map(([a, b]) =>
      Math.hypot(graph.nodes[a]!.x - graph.nodes[b]!.x, graph.nodes[a]!.y - graph.nodes[b]!.y),
    ),
  );
  const scale = Math.max(
    0.05,
    Math.min(
      (size.width - 110) / Math.max(150, maxX - minX),
      (size.height - 180) / Math.max(150, maxY - minY),
      1,
      graph.nodes.length <= 60 ? 200 / longestEdge : 1,
    ),
  );
  return {
    scale,
    x: size.width / 2 - ((minX + maxX) / 2) * scale,
    y: size.height / 2 - ((minY + maxY) / 2) * scale,
  };
}

export function isMemoryLesson(path: string) {
  return path.split("/").at(-1)?.toLowerCase() === "lezioni.md";
}

export function placeMemoryLabels(
  candidates: {
    id: string;
    x: number;
    y: number;
    width: number;
    priority: number;
    required?: boolean;
  }[],
) {
  const placed: typeof candidates = [];
  for (const original of [...candidates].sort(
    (a, b) =>
      Number(Boolean(b.required)) - Number(Boolean(a.required)) ||
      b.priority - a.priority ||
      a.id.localeCompare(b.id),
  )) {
    const candidate = { ...original };
    const overlaps = () =>
      placed.some(
        (other) =>
          Math.abs(candidate.x - other.x) < (candidate.width + other.width) / 2 + 8 &&
          Math.abs(candidate.y - other.y) < 22,
      );
    if (candidate.required) {
      // Keep lessons and the selected sheet readable by moving a colliding label, not hiding it.
      while (overlaps()) candidate.y += 22;
    } else if (overlaps()) continue;
    placed.push(candidate);
  }
  return placed;
}
