import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { MemorySheet } from "@rakazo/contracts";
import { LogoAvatar } from "@rakazo/ui-web";
import { Maximize, Minus, Plus, Search, X } from "lucide-react";
import type { CSSProperties } from "react";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MemoryLabelRect, MemoryLabelSize } from "./memory-graph";
import {
  fitMemoryGraph,
  isMemoryLesson,
  layoutMemoryGraph,
  memoryNeighbors,
  placeMemoryLabels,
} from "./memory-graph";
import type { MemoryView } from "./memory-neural";
import {
  memoryAppearance,
  memoryCurve,
  memoryLabelPaths,
  nearestMemoryPoint,
  placeMemoryAgents,
} from "./memory-neural";
import { useMemoryViewport } from "./use-memory-viewport";

export function MemoryMap({
  sheets,
  selected,
  onSelect,
  query,
  setQuery,
  mobile = false,
}: {
  sheets: MemorySheet[];
  selected: string | null;
  onSelect: (path: string | null) => void;
  query: string;
  setQuery: (query: string) => void;
  mobile?: boolean;
}) {
  const { t } = useLingui();
  const container = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLDivElement>(null);
  const legend = useRef<HTMLFieldSetElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 700 });
  const [sheetHeight, setSheetHeight] = useState(344);
  const [legendHeight, setLegendHeight] = useState(0);
  const [occupied, setOccupied] = useState<MemoryLabelRect[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [reduced, setReduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const graph = useMemo(() => layoutMemoryGraph(sheets, mobile), [sheets, mobile]);
  const appearance = useMemo(() => memoryAppearance(graph), [graph]);
  const fit = useMemo(
    () => fitMemoryGraph(graph, size, mobile, Math.max(124, legendHeight + 32)),
    [graph, size, mobile, legendHeight],
  );
  const neighbors = useMemo(
    () => new Set(selected ? memoryNeighbors(sheets, selected).map((sheet) => sheet.path) : []),
    [sheets, selected],
  );
  const needle = query.trim().toLocaleLowerCase();
  const matches = useMemo(
    () =>
      needle.length >= 2
        ? new Set(
            sheets
              .filter((sheet) => sheet.title.toLocaleLowerCase().includes(needle))
              .map((sheet) => sheet.path),
          )
        : null,
    [sheets, needle],
  );
  const folders = useMemo(
    () =>
      [...new Set(sheets.map((sheet) => sheet.folder))]
        .sort()
        .map((name) => ({ name, sheets: sheets.filter((sheet) => sheet.folder === name) })),
    [sheets],
  );
  const [labelSizes, setLabelSizes] = useState(
    () => new Map<string, { regular: MemoryLabelSize; selected: MemoryLabelSize }>(),
  );
  const bottom = mobile && selected ? sheetHeight : mobile ? 124 : 96;
  const choose = useCallback(
    (path: string) => {
      if (folder !== null && sheets.find((sheet) => sheet.path === path)?.folder !== folder)
        setFolder(null);
      onSelect(path);
    },
    [folder, sheets, onSelect],
  );
  const camera = useMemoryViewport({
    container,
    fit,
    size,
    points: graph.nodes,
    bottom,
    reduced,
    onTap(point, view) {
      const hit = nearestMemoryPoint(
        graph.nodes.map((node) => ({
          x: node.x * view.scale + view.x,
          y: node.y * view.scale + view.y,
          radius:
            appearance.radius(node.degree) * Math.min(1.25, Math.max(1, view.scale / fit.scale)),
        })),
        point,
      );
      if (hit >= 0) choose(graph.nodes[hit]!.sheet.path);
      else onSelect(null);
    },
  });
  const cameraActions = useRef(camera);
  cameraActions.current = camera;
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const preview =
      mobile && selected
        ? element.parentElement?.querySelector<HTMLElement>(".memory-bottom-sheet")
        : null;
    const measure = () => {
      const origin = element.getBoundingClientRect();
      const rects = [
        search.current,
        ...(!mobile || !selected ? [legend.current, controls.current] : []),
        preview,
      ].flatMap((control) => {
        if (!control) return [];
        const rect = control.getBoundingClientRect();
        if (!rect.width || !rect.height) return [];
        return [
          {
            left: rect.left - origin.left - 4,
            top: control === preview ? origin.height - rect.height - 4 : rect.top - origin.top - 4,
            width: rect.width + 8,
            height: rect.height + 8,
          },
        ];
      });
      setOccupied(rects);
      if (preview) setSheetHeight(preview.getBoundingClientRect().height);
      if (legend.current && !legend.current.hidden)
        setLegendHeight(legend.current.getBoundingClientRect().height);
    };
    const observer = new ResizeObserver(measure);
    for (const control of [element, search.current, legend.current, controls.current, preview])
      if (control) observer.observe(control);
    measure();
    return () => observer.disconnect();
  }, [mobile, selected, matches, folders]);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(preference.matches);
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => container.current?.setAttribute("data-entering", "false"), 520);
    return () => clearTimeout(timer);
  }, []);
  useLayoutEffect(() => {
    let active = true;
    const measure = () => {
      const element = container.current;
      if (!active || !element) return;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
      const text = document.createElementNS(svg.namespaceURI, "text") as SVGTextElement;
      const style = getComputedStyle(element);
      text.style.fontFamily = style.fontFamily;
      svg.append(text);
      element.append(svg);
      const sizes = new Map<string, { regular: MemoryLabelSize; selected: MemoryLabelSize }>();
      for (const entry of [
        ...sheets.map((sheet) => ({ id: sheet.path, title: sheet.title })),
        ...folders.map((group) => ({
          id: `folder:${group.name}`,
          title: group.sheets[0]!.agentName || t`Unfiled`,
        })),
      ]) {
        text.textContent = entry.title;
        const read = (selected: boolean) => {
          text.style.fontSize = selected ? "13px" : "12px";
          text.style.fontWeight =
            selected || entry.id.startsWith("folder:") ? "600" : style.fontWeight;
          const box = text.getBBox();
          return { width: box.width, height: box.height, ascent: -box.y };
        };
        sizes.set(entry.id, { regular: read(false), selected: read(true) });
      }
      svg.remove();
      setLabelSizes(sizes);
    };
    measure();
    void document.fonts.ready.then(measure);
    return () => {
      active = false;
    };
  }, [sheets, folders, t]);
  useEffect(() => {
    if (!mobile || !selected) return;
    const node = graph.nodes.find((node) => node.sheet.path === selected);
    if (!node) return;
    const scale = Math.max(cameraActions.current.current.current.scale, fit.scale * 1.5);
    cameraActions.current.move(
      {
        scale,
        x: size.width / 2 - node.x * scale,
        y: 62 + Math.max(44, size.height - sheetHeight - 62) / 2 - node.y * scale,
      },
      true,
    );
  }, [selected, mobile, sheetHeight, graph, fit, size]);
  const { viewport } = camera;
  const zoom = viewport.scale / fit.scale;
  const points = graph.nodes.map((node) => ({
    ...node,
    x: node.x * viewport.scale + viewport.x,
    y: node.y * viewport.scale + viewport.y,
    radius:
      node.sheet.path === selected
        ? Math.max(9, appearance.radius(node.degree)) + 5.8
        : appearance.radius(node.degree) * Math.min(1.25, Math.max(1, zoom)),
    highlighted: selected
      ? node.sheet.path === selected || neighbors.has(node.sheet.path)
      : matches
        ? matches.has(node.sheet.path)
        : false,
  }));
  const agents =
    mobile && selected
      ? []
      : placeMemoryAgents(
          folders.map((group) => ({
            id: group.name,
            width:
              (labelSizes.get(`folder:${group.name}`)?.regular.width ??
                group.sheets[0]!.agentName.length * 7) + 24,
            points: points.filter((node) => node.sheet.folder === group.name),
          })),
          points,
          size,
          occupied,
        );
  const eligible = memoryLabelPaths(graph, { zoom, selected, matches, folder });
  const labels = placeMemoryLabels(
    points.flatMap((node) => {
      if (
        (!eligible.has(node.sheet.path) && hovered !== node.sheet.path) ||
        node.x < 0 ||
        node.x > size.width ||
        node.y < 0 ||
        node.y > size.height
      )
        return [];
      const chosen = node.sheet.path === selected;
      return [
        {
          id: node.sheet.path,
          x: node.x,
          y: node.y,
          radius: node.radius,
          allowDimmedPoints: !selected && Boolean(matches?.has(node.sheet.path)),
          ...(labelSizes.get(node.sheet.path)?.[chosen ? "selected" : "regular"] ?? {
            width: node.sheet.title.length * 6.7,
            height: 15,
            ascent: 12,
          }),
          priority: chosen
            ? 1000
            : hovered === node.sheet.path
              ? 900
              : neighbors.has(node.sheet.path) || matches?.has(node.sheet.path)
                ? 800
                : isMemoryLesson(node.sheet.path)
                  ? 700
                  : node.degree,
          required:
            chosen || neighbors.has(node.sheet.path) || Boolean(matches?.has(node.sheet.path)),
        },
      ];
    }),
    points,
    size,
    [...occupied, ...agents],
  );
  const count = matches?.size ?? 0;
  return (
    <div
      className="memory-map"
      data-sidebar-swipe="ignore"
      ref={container}
      data-reduced-motion={reduced}
      data-selected={Boolean(selected)}
      data-entering="true"
      data-breathing={appearance.clouds && !selected && !reduced}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: SVG nodes provide keyboard controls; a fieldset cannot replace this SVG. */}
      <svg
        className="memory-graph"
        role="group"
        aria-label={t`Map of memory sheets`}
        width={size.width}
        height={size.height}
        {...camera.handlers}
        onKeyDown={(event) => {
          if (event.key === "Escape") onSelect(null);
        }}
      >
        <g ref={camera.world} className="memory-world">
          <NeuralScene
            graph={graph}
            fit={fit}
            appearance={appearance}
            selected={selected}
            neighbors={neighbors}
            matches={matches}
            folder={folder}
            onChoose={choose}
            onHover={setHovered}
          />
        </g>
        <g className="memory-label-layer">
          {agents.map((label) => {
            const group = folders.find((group) => group.name === label.id)!;
            const dimmed = matches && !group.sheets.some((sheet) => matches.has(sheet.path));
            return (
              <g key={label.id} className="memory-agent-name" opacity={dimmed ? 0.45 : 1}>
                <svg x={label.left} y={label.top + 1} width={18} height={18} aria-hidden="true">
                  <LogoAvatar size={18} avatarValue={group.sheets[0]!.color} motion={false} />
                </svg>
                <text x={label.left + 24} y={label.top + 14}>
                  {group.sheets[0]!.agentName || t`Unfiled`}
                </text>
              </g>
            );
          })}
          {labels.map((label) => (
            <text
              key={label.id}
              x={label.x}
              y={label.y}
              textAnchor="middle"
              className={label.id === selected ? "selected" : ""}
            >
              {sheets.find((sheet) => sheet.path === label.id)!.title}
            </text>
          ))}
        </g>
      </svg>
      <div className="memory-map-search" ref={search}>
        <div className="memory-search-field" data-active={Boolean(matches)}>
          <Search size={16} aria-hidden="true" />
          <input
            className="memory-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t`Search in the map`}
            aria-label={t`Search in the map`}
            maxLength={256}
          />
          {matches ? (
            <span className="memory-search-count" role="status">
              {count ? (
                <Plural value={count} one="# sheet" other="# sheets" />
              ) : (
                <Trans>No sheets</Trans>
              )}
            </span>
          ) : null}
          {query ? (
            <button
              type="button"
              className="memory-search-clear"
              aria-label={t`Clear search`}
              onClick={() => setQuery("")}
            >
              <X size={16} />
            </button>
          ) : null}
        </div>
        {matches && !count ? (
          <p className="memory-map-no-results" role="status">
            <Trans>No sheets with this name.</Trans>
          </p>
        ) : !mobile && matches ? (
          <div className="memory-search-results">
            {sheets
              .filter((sheet) => matches.has(sheet.path))
              .slice(0, 20)
              .map((sheet) => (
                <button
                  type="button"
                  key={sheet.path}
                  onClick={() => {
                    choose(sheet.path);
                    const node = graph.nodes.find((node) => node.sheet.path === sheet.path)!;
                    const scale = Math.max(viewport.scale, fit.scale * 1.5);
                    camera.move(
                      {
                        scale,
                        x: size.width / 2 - node.x * scale,
                        y: size.height / 2 - node.y * scale,
                      },
                      true,
                    );
                  }}
                >
                  {sheet.title}
                </button>
              ))}
          </div>
        ) : null}
      </div>
      {sheets.length === 1 && !selected ? (
        <p className="memory-single-hint">
          <Trans>Connections will appear here with your next sheet.</Trans>
        </p>
      ) : null}
      <fieldset
        className="memory-legend"
        aria-label={t`Filter by agent`}
        ref={legend}
        hidden={mobile && Boolean(selected)}
      >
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
      <div className="memory-zoom" ref={controls} hidden={mobile && Boolean(selected)}>
        {!mobile ? (
          <>
            <button type="button" aria-label={t`Zoom in`} onClick={() => camera.zoom(1.25)}>
              <Plus size={17} />
            </button>
            <button type="button" aria-label={t`Zoom out`} onClick={() => camera.zoom(0.8)}>
              <Minus size={17} />
            </button>
          </>
        ) : null}
        <button type="button" aria-label={t`Show all`} onClick={() => camera.move(fit, true)}>
          <Maximize size={17} />
        </button>
      </div>
    </div>
  );
}

const NeuralScene = memo(function NeuralScene({
  graph,
  fit,
  appearance,
  selected,
  neighbors,
  matches,
  folder,
  onChoose,
  onHover,
}: {
  graph: ReturnType<typeof layoutMemoryGraph>;
  fit: MemoryView;
  appearance: ReturnType<typeof memoryAppearance>;
  selected: string | null;
  neighbors: Set<string>;
  matches: Set<string> | null;
  folder: string | null;
  onChoose: (path: string) => void;
  onHover: (path: string | null) => void;
}) {
  const filter = useId();
  const points = graph.nodes.map((node) => ({
    ...node,
    x: node.x * fit.scale + fit.x,
    y: node.y * fit.scale + fit.y,
  }));
  const lit = (path: string, agent: string) =>
    selected
      ? path === selected || neighbors.has(path)
      : matches
        ? matches.has(path)
        : folder === null || folder === agent;
  const filtered = Boolean(selected || matches || folder !== null);
  return (
    <>
      <defs>
        <filter id={filter} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={appearance.blur} />
        </filter>
      </defs>
      {appearance.clouds
        ? [...new Set(points.map((node) => node.sheet.folder))].map((name) => (
            <g
              key={name}
              className="memory-cloud"
              filter={`url(#${filter})`}
              opacity={
                filtered ? "calc(var(--memory-cloud-opacity) * 0.5)" : "var(--memory-cloud-opacity)"
              }
            >
              {points
                .filter((node) => node.sheet.folder === name)
                .map((node) => (
                  <circle
                    key={node.sheet.path}
                    cx={node.x}
                    cy={node.y}
                    r={appearance.cloudRadius}
                    fill={node.sheet.color}
                  />
                ))}
            </g>
          ))
        : null}
      <g className="memory-edges">
        {graph.edges.map(([a, b], index) => {
          const from = points[a]!,
            to = points[b]!;
          const highlighted = selected === from.sheet.path || selected === to.sheet.path;
          const sameFolder =
            folder !== null && from.sheet.folder === folder && to.sheet.folder === folder;
          return (
            <path
              key={`${a}:${b}`}
              d={memoryCurve(from, to, index)}
              fill="none"
              vectorEffect="non-scaling-stroke"
              stroke={
                highlighted
                  ? "var(--memory-ink)"
                  : sameFolder
                    ? "var(--memory-filter-line)"
                    : "var(--memory-graph-line)"
              }
              strokeWidth={highlighted ? 1.4 : appearance.lineWidth}
              opacity={
                filtered &&
                !highlighted &&
                (!lit(from.sheet.path, from.sheet.folder) ||
                  !lit(to.sheet.path, to.sheet.folder) ||
                  selected)
                  ? 0.45
                  : 1
              }
            />
          );
        })}
      </g>
      {points.map((node, index) => {
        const chosen = node.sheet.path === selected;
        const active = lit(node.sheet.path, node.sheet.folder);
        const radius = chosen
          ? Math.max(9, appearance.radius(node.degree))
          : appearance.radius(node.degree);
        return (
          <g
            key={node.sheet.path}
            className="memory-node-travel"
            style={
              {
                "--memory-from-x": `${(node.cx - graph.nodes[index]!.x) * fit.scale}px`,
                "--memory-from-y": `${(node.cy - graph.nodes[index]!.y) * fit.scale}px`,
              } as CSSProperties
            }
          >
            {appearance.halos.has(node.sheet.path) && active ? (
              <circle
                className="memory-halo"
                cx={node.x}
                cy={node.y}
                r={radius * 2.4}
                fill={node.sheet.color}
                style={
                  {
                    animationDelay: `${-index * 0.17}s`,
                    "--memory-radius": `${radius * 2.4}px`,
                  } as CSSProperties
                }
              />
            ) : null}
            {/* biome-ignore lint/a11y/useSemanticElements: SVG has no native button; this node handles Enter and Space. */}
            <g
              className="memory-node"
              role="button"
              tabIndex={0}
              aria-label={node.sheet.title}
              aria-pressed={chosen}
              data-lit={active}
              opacity={
                active
                  ? 1
                  : selected
                    ? "var(--memory-unrelated-opacity)"
                    : "var(--memory-other-agent-opacity)"
              }
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onChoose(node.sheet.path);
                }
              }}
              onMouseEnter={() => onHover(node.sheet.path)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(node.sheet.path)}
              onBlur={() => onHover(null)}
            >
              <title>{node.sheet.title}</title>
              <circle
                className="memory-hit"
                cx={node.x}
                cy={node.y}
                r={Math.max(22, radius + 5)}
                style={{ "--memory-radius": `${Math.max(22, radius + 5)}px` } as CSSProperties}
                fill="transparent"
              />
              {chosen ? (
                <circle
                  className="memory-selection-ring"
                  cx={node.x}
                  cy={node.y}
                  r={radius + 5}
                  style={{ "--memory-radius": `${radius + 5}px` } as CSSProperties}
                  fill="var(--primary-foreground)"
                  stroke="var(--memory-ink)"
                  strokeWidth={1.6}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              <circle
                className="memory-point"
                style={{ "--memory-radius": `${radius}px` } as CSSProperties}
                cx={node.x}
                cy={node.y}
                r={radius}
                fill={node.sheet.color}
                stroke={active && filtered ? "var(--primary-foreground)" : "none"}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          </g>
        );
      })}
    </>
  );
});
