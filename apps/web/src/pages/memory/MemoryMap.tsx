import { Trans, useLingui } from "@lingui/react/macro";
import type { MemorySheet } from "@rakazo/contracts";
import { Maximize, Minus, Plus, Search } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MemoryLabelSize } from "./memory-graph";
import {
  fitMemoryGraph,
  isMemoryLesson,
  layoutMemoryGraph,
  memoryNeighbors,
  placeMemoryLabels,
} from "./memory-graph";

export function MemoryMap({
  sheets,
  selected,
  onSelect,
  query,
  setQuery,
  results,
  searchError,
}: {
  sheets: MemorySheet[];
  selected: string | null;
  onSelect: (path: string | null) => void;
  query: string;
  setQuery: (query: string) => void;
  results: MemorySheet[];
  searchError: string | null;
}) {
  const { t } = useLingui();
  const graph = useMemo(() => layoutMemoryGraph(sheets), [sheets]);
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 700 });
  const [view, setView] = useState<{ scale: number; x: number; y: number } | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [labelSizes, setLabelSizes] = useState(
    () => new Map<string, { regular: MemoryLabelSize; selected: MemoryLabelSize }>(),
  );
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    let active = true;
    const measure = () => {
      if (!active) return;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
      const text = document.createElementNS(svg.namespaceURI, "text") as SVGTextElement;
      const style = getComputedStyle(element);
      text.style.fontFamily = style.fontFamily;
      svg.append(text);
      element.append(svg);
      const sizes = new Map<string, { regular: MemoryLabelSize; selected: MemoryLabelSize }>();
      for (const sheet of sheets) {
        text.textContent = sheet.title;
        const read = (selected: boolean) => {
          text.style.fontSize = selected ? "13px" : "12px";
          text.style.fontWeight = selected ? "600" : style.fontWeight;
          const box = text.getBBox();
          return { width: box.width, height: box.height, ascent: -box.y };
        };
        sizes.set(sheet.path, { regular: read(false), selected: read(true) });
      }
      svg.remove();
      setLabelSizes(sizes);
    };
    measure();
    void document.fonts.ready.then(measure);
    return () => {
      active = false;
    };
  }, [sheets]);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fit = useMemo(() => fitMemoryGraph(graph, size), [graph, size]);
  const viewport = view ?? fit;
  const latestView = useRef(viewport);
  latestView.current = viewport;
  function zoom(factor: number, x = size.width / 2, y = size.height / 2) {
    const current = latestView.current;
    const scale = Math.min(8, Math.max(0.05, current.scale * factor));
    setView({
      scale,
      x: x - ((x - current.x) * scale) / current.scale,
      y: y - ((y - current.y) * scale) / current.scale,
    });
  }
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("svg.memory-graph")) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const current = latestView.current;
      const scale = Math.min(8, Math.max(0.05, current.scale * Math.exp(-event.deltaY * 0.0015)));
      const x = event.clientX - rect.left,
        y = event.clientY - rect.top;
      setView({
        scale,
        x: x - ((x - current.x) * scale) / current.scale,
        y: y - ((y - current.y) * scale) / current.scale,
      });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  const neighbors = useMemo(
    () => new Set(selected ? memoryNeighbors(sheets, selected).map((sheet) => sheet.path) : []),
    [sheets, selected],
  );
  const folders = useMemo(
    () =>
      [...new Set(sheets.map((sheet) => sheet.folder))]
        .sort()
        .map((name) => ({ name, sheets: sheets.filter((sheet) => sheet.folder === name) })),
    [sheets],
  );
  const top = new Set(
    graph.nodes
      .filter((node) => node.sheet.folder === folder && !isMemoryLesson(node.sheet.path))
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 4)
      .map((node) => node.sheet.path),
  );
  const small = sheets.length > 150;
  const points = graph.nodes.map((node) => ({
    ...node,
    x: node.x * viewport.scale + viewport.x,
    y: node.y * viewport.scale + viewport.y,
    radius: (small ? 2.6 : 4.2) + (small ? 0.95 : 1.5) * Math.sqrt(node.degree),
  }));
  const candidates = points.flatMap((node) => {
    const chosen = node.sheet.path === selected;
    const lesson = isMemoryLesson(node.sheet.path);
    const visible =
      folder !== null
        ? node.sheet.folder === folder && (lesson || top.has(node.sheet.path))
        : chosen ||
          neighbors.has(node.sheet.path) ||
          lesson ||
          (sheets.length <= 60 && node.degree >= 3) ||
          viewport.scale > fit.scale * 2.2;
    if (!visible && hovered !== node.sheet.path) return [];
    if (node.x < 0 || node.x > size.width || node.y < 0 || node.y > size.height - 28) return [];
    return [
      {
        id: node.sheet.path,
        required:
          chosen ||
          lesson ||
          hovered === node.sheet.path ||
          (folder !== null && top.has(node.sheet.path)),
        x: node.x,
        y: node.y,
        radius: node.radius + (chosen ? 4.8 : 0),
        ...(labelSizes.get(node.sheet.path)?.[chosen ? "selected" : "regular"] ?? {
          width: node.sheet.title.length * 6.7,
          height: 15,
          ascent: 12,
        }),
        priority: chosen
          ? 100
          : hovered === node.sheet.path
            ? 99
            : neighbors.has(node.sheet.path)
              ? 90
              : lesson
                ? 80
                : node.degree,
      },
    ];
  });
  const labels = new Map(
    placeMemoryLabels(
      candidates,
      points.map((node) => ({
        x: node.x,
        y: node.y,
        radius: node.radius + (node.sheet.path === selected ? 4.8 : 0),
        highlighted: node.sheet.path === selected || neighbors.has(node.sheet.path),
      })),
      size,
    ).map((label) => [label.id, label]),
  );
  function choose(path: string) {
    if (folder !== null && sheets.find((sheet) => sheet.path === path)?.folder !== folder)
      setFolder(null);
    onSelect(path);
  }
  return (
    <div className="memory-map" ref={container}>
      {/* biome-ignore lint/a11y/useSemanticElements: SVG nodes provide keyboard controls; a fieldset cannot replace this SVG. */}
      <svg
        className="memory-graph"
        role="group"
        aria-label={t`Map of memory sheets`}
        width={size.width}
        height={size.height}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            originX: viewport.x,
            originY: viewport.y,
            moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start) return;
          const dx = event.clientX - start.x,
            dy = event.clientY - start.y;
          if (Math.hypot(dx, dy) > 3) start.moved = true;
          if (start.moved)
            setView({ scale: viewport.scale, x: start.originX + dx, y: start.originY + dy });
        }}
        onPointerUp={(event) => {
          if (!drag.current?.moved) {
            const rect = event.currentTarget.getBoundingClientRect();
            const x = event.clientX - rect.left,
              y = event.clientY - rect.top;
            const hit = points.find(
              (point) => Math.hypot(point.x - x, point.y - y) <= point.radius + 5,
            );
            if (hit) choose(hit.sheet.path);
            else onSelect(null);
          }
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        {graph.edges.map(([a, b]) => {
          const from = points[a]!,
            to = points[b]!;
          const highlighted = selected === from.sheet.path || selected === to.sheet.path;
          const sameFolder = from.sheet.folder === folder && to.sheet.folder === folder;
          return (
            <line
              key={`${a}:${b}`}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={
                folder !== null && sameFolder
                  ? "var(--memory-filter-line)"
                  : highlighted
                    ? "var(--memory-ink)"
                    : "var(--memory-graph-line)"
              }
              strokeWidth={highlighted ? 1.4 : small ? 0.7 : 1}
              data-dimmed={folder !== null && !sameFolder}
              opacity={folder !== null && !sameFolder ? 0.3 : 1}
            />
          );
        })}
        {points.map((node) => {
          const chosen = selected === node.sheet.path;
          const opacity =
            folder !== null
              ? node.sheet.folder === folder
                ? 1
                : "var(--memory-other-agent-opacity)"
              : selected && !chosen && !neighbors.has(node.sheet.path)
                ? "var(--memory-unrelated-opacity)"
                : 1;
          return (
            // biome-ignore lint/a11y/useSemanticElements: SVG has no native button; this node handles Enter and Space.
            <g
              key={node.sheet.path}
              role="button"
              tabIndex={0}
              aria-label={node.sheet.title}
              aria-pressed={chosen}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  choose(node.sheet.path);
                }
              }}
              onMouseEnter={() => setHovered(node.sheet.path)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(node.sheet.path)}
              onBlur={() => setHovered(null)}
            >
              <title>{node.sheet.title}</title>
              <circle cx={node.x} cy={node.y} r={node.radius + 5} fill="transparent" />
              <circle
                cx={node.x}
                cy={node.y}
                r={node.radius}
                fill={node.sheet.color}
                opacity={opacity}
              />
              {chosen ? (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={node.radius + 4}
                  fill="none"
                  stroke="var(--memory-ink)"
                  strokeWidth={1.6}
                />
              ) : null}
              {labels.has(node.sheet.path) ? (
                <text
                  x={labels.get(node.sheet.path)!.x}
                  y={labels.get(node.sheet.path)!.y}
                  className={chosen ? "selected" : ""}
                  textAnchor="middle"
                >
                  {node.sheet.title}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="memory-map-search">
        <div className="memory-search-field">
          <Search size={16} aria-hidden="true" />
          <input
            className="memory-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t`Search in the map`}
            aria-label={t`Search in the map`}
            maxLength={256}
          />
        </div>
        {query.trim() ? (
          <div className="memory-search-results">
            {searchError ? (
              <p role="alert">{searchError}</p>
            ) : results.length ? (
              results.slice(0, 20).map((sheet) => (
                <button
                  type="button"
                  key={sheet.path}
                  onClick={() => {
                    choose(sheet.path);
                    setQuery("");
                    const point = graph.nodes.find((node) => node.sheet.path === sheet.path)!;
                    const scale = Math.max(viewport.scale, fit.scale * 1.5);
                    setView({
                      scale,
                      x: size.width / 2 - point.x * scale,
                      y: size.height / 2 - point.y * scale,
                    });
                  }}
                >
                  {sheet.title}
                </button>
              ))
            ) : (
              <p>
                <Trans>No sheets found</Trans>
              </p>
            )}
          </div>
        ) : null}
      </div>
      <fieldset className="memory-legend" aria-label={t`Filter by agent`}>
        {folders.map((group) => (
          <button
            type="button"
            key={group.name}
            aria-pressed={folder === group.name}
            className={folder !== null && folder !== group.name ? "dimmed" : ""}
            onClick={() => {
              setFolder(folder === group.name ? null : group.name);
              onSelect(null);
            }}
          >
            <span className="memory-dot" style={{ background: group.sheets[0]!.color }} />
            {group.sheets[0]!.agentName || t`Unfiled`}
            <small>{group.sheets.length}</small>
          </button>
        ))}
      </fieldset>
      <div className="memory-zoom">
        <button type="button" aria-label={t`Zoom in`} onClick={() => zoom(1.25)}>
          <Plus size={17} />
        </button>
        <button type="button" aria-label={t`Zoom out`} onClick={() => zoom(0.8)}>
          <Minus size={17} />
        </button>
        <button type="button" aria-label={t`Show all`} onClick={() => setView(null)}>
          <Maximize size={17} />
        </button>
      </div>
    </div>
  );
}
