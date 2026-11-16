import type { MemorySheet } from "@rakazo/contracts";

export function memoryNeighbors(sheets: readonly MemorySheet[], path: string) {
  const outgoing = new Set(sheets.find((sheet) => sheet.path === path)?.links);
  return sheets.filter(
    (sheet) => sheet.path !== path && (outgoing.has(sheet.path) || sheet.links.includes(path)),
  );
}

export function layoutMemoryGraph(sheets: readonly MemorySheet[], mobile = false) {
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
  const columns = mobile ? (folders.length <= 3 ? 1 : 2) : Math.ceil(Math.sqrt(folders.length));
  const counts = new Map<string, number>();
  const nodes = ordered.map((sheet, index) => {
    const group = folders.indexOf(sheet.folder);
    const local = counts.get(sheet.folder) ?? 0;
    counts.set(sheet.folder, local + 1);
    const angle = local * 2.399963229728653;
    const radius = Math.sqrt(local) * 21;
    const cx =
      (group % columns) * spacing +
      (Math.floor(group / columns) % 2 ? spacing * (mobile ? 0.35 : 0.15) : 0);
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
  if (nodes.length <= 60) {
    // Small maps use a fixed 1.5 fit scale. Relax their screen-space distances once,
    // leaving the dense-map layout and its fit-to-area behavior unchanged.
    const movePair = (a: (typeof nodes)[number], b: (typeof nodes)[number], target: number) => {
      const dx = b.x - a.x || 0.01,
        dy = b.y - a.y || 0.01;
      const distance = Math.hypot(dx, dy);
      const amount = ((distance - target) * 0.25) / distance;
      a.x += dx * amount;
      a.y += dy * amount;
      b.x -= dx * amount;
      b.y -= dy * amount;
    };
    for (let step = 0; step < 240; step++) {
      for (const [i, j] of edges) {
        const a = nodes[i]!,
          b = nodes[j]!;
        if (a.sheet.folder === b.sheet.folder) movePair(a, b, 95 / 1.5);
        else if (Math.hypot(a.x - b.x, a.y - b.y) > 255 / 1.5) movePair(a, b, 255 / 1.5);
      }
      for (let i = 0; i < nodes.length; i++)
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i]!,
            b = nodes[j]!;
          if (Math.hypot(a.x - b.x, a.y - b.y) < 62 / 1.5) movePair(a, b, 62 / 1.5);
        }
    }
  }
  return { nodes, edges };
}

export function fitMemoryGraph(
  graph: ReturnType<typeof layoutMemoryGraph>,
  size: { width: number; height: number },
  mobile = false,
  bottom = 124,
) {
  const xs = graph.nodes.flatMap((node) => [node.x, node.cx]),
    ys = graph.nodes.flatMap((node) => [node.y, node.cy]);
  const minX = Math.min(0, ...xs),
    maxX = Math.max(0, ...xs);
  const minY = Math.min(0, ...ys),
    maxY = Math.max(0, ...ys);
  const scale = Math.max(
    0.05,
    Math.min(
      (size.width - (mobile ? 60 : 180)) / Math.max(150, maxX - minX),
      (size.height - (mobile ? 116 + bottom : 192)) / Math.max(150, maxY - minY),
      graph.nodes.length <= 60 ? 1.5 : 1,
    ),
  );
  return {
    scale,
    x: size.width / 2 - ((minX + maxX) / 2) * scale,
    y: (size.height + (mobile ? 116 - bottom : 0)) / 2 - ((minY + maxY) / 2) * scale,
  };
}

export function isMemoryLesson(path: string) {
  return path.split("/").at(-1)?.toLowerCase() === "lezioni.md";
}

export type MemoryLabelSize = { width: number; height: number; ascent: number };
export type MemoryLabelCandidate = MemoryLabelSize & {
  id: string;
  x: number;
  y: number;
  radius: number;
  priority: number;
  required?: boolean;
};
export type MemoryLabelRect = { left: number; top: number; width: number; height: number };

export function placeMemoryLabels(
  candidates: MemoryLabelCandidate[],
  points: readonly { x: number; y: number; radius: number; highlighted?: boolean }[],
  size: { width: number; height: number },
  occupied: readonly MemoryLabelRect[] = [],
) {
  const dense = points.length > 60;
  const placed: (MemoryLabelCandidate & { left: number; top: number; position: string })[] = [];
  for (const candidate of [...candidates].sort(
    (a, b) =>
      Number(dense && isMemoryLesson(b.id)) - Number(dense && isMemoryLesson(a.id)) ||
      Number(Boolean(b.required)) - Number(Boolean(a.required)) ||
      b.priority - a.priority ||
      a.id.localeCompare(b.id),
  )) {
    const { x, y, radius, width, height, ascent } = candidate;
    const lesson = dense && isMemoryLesson(candidate.id);
    const positions = (gap: number) => {
      const sideGap = Math.min(24, gap + 1);
      const diagonal = (radius + sideGap) / Math.SQRT2;
      return [
        { position: "below", left: x - width / 2, top: y + radius + gap },
        { position: "above", left: x - width / 2, top: y - radius - gap - height },
        { position: "right", left: x + radius + sideGap, top: y - height / 2 },
        { position: "left", left: x - radius - sideGap - width, top: y - height / 2 },
        { position: "below-right", left: x + diagonal, top: y + diagonal },
        { position: "above-right", left: x + diagonal, top: y - diagonal - height },
        { position: "below-left", left: x - diagonal - width, top: y + diagonal },
        { position: "above-left", left: x - diagonal - width, top: y - diagonal - height },
      ];
    };
    const free = ({ left, top }: { left: number; top: number }, allowDimmedPoints = false) => {
      if (left < 2 || top < 2 || left + width > size.width - 2 || top + height > size.height - 2)
        return false;
      if (
        points.some((point) => {
          if (allowDimmedPoints && !point.highlighted) return false;
          const dx = Math.max(left - point.x, 0, point.x - left - width);
          const dy = Math.max(top - point.y, 0, point.y - top - height);
          return Math.hypot(dx, dy) < point.radius + 3;
        })
      )
        return false;
      return ![...occupied, ...placed].some(
        (other) =>
          left < other.left + other.width + 4 &&
          left + width + 4 > other.left &&
          top < other.top + other.height + 4 &&
          top + height + 4 > other.top,
      );
    };
    let slot = positions(6).find((position) => free(position));
    if (lesson) {
      for (let gap = 7; !slot && gap <= 24; gap++)
        slot = positions(gap).find((position) => free(position));
      // Dense maps keep lessons readable even when every nearby slot contains small points.
      // Their halo may cover dimmed points, but never highlighted points or another label.
      // If no such slot fits, the lesson waits for enough room after zooming too.
      for (let gap = 6; !slot && gap <= 24; gap++)
        slot = positions(gap).find((position) => free(position, true));
    }
    if (slot)
      placed.push({ ...candidate, ...slot, x: slot.left + width / 2, y: slot.top + ascent });
  }
  return placed;
}
