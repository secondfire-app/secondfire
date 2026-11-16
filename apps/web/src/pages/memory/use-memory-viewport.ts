import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MemoryView } from "./memory-neural";
import { constrainMemoryView } from "./memory-neural";

type Position = { x: number; y: number };
export function useMemoryViewport({
  container,
  fit,
  size,
  points,
  bottom,
  reduced,
  onTap,
}: {
  container: RefObject<HTMLDivElement | null>;
  fit: MemoryView;
  size: { width: number; height: number };
  points: readonly Position[];
  bottom: number;
  reduced: boolean;
  onTap: (point: Position, view: MemoryView) => void;
}) {
  const world = useRef<SVGGElement>(null);
  const [viewport, setViewport] = useState(fit);
  const current = useRef(fit);
  const frame = useRef(0);
  const lastZoom = useRef(1);
  const pointers = useRef(new Map<number, Position>());
  const gesture = useRef<{
    center: Position;
    distance: number;
    view: MemoryView;
    moved: boolean;
  } | null>(null);
  const lastTap = useRef<{ time: number; point: Position } | null>(null);
  const options = useRef({ fit, size, points, bottom, reduced, onTap });
  options.current = { fit, size, points, bottom, reduced, onTap };

  function paint(view: MemoryView) {
    current.current = view;
    const base = options.current.fit;
    const zoom = view.scale / base.scale;
    if (zoom !== lastZoom.current) {
      world.current?.style.setProperty(
        "--memory-radius-scale",
        String(Math.min(1.25, Math.max(1, zoom)) / zoom),
      );
      world.current?.style.setProperty("--memory-fixed-radius-scale", String(1 / zoom));
      lastZoom.current = zoom;
    }
    world.current?.setAttribute(
      "transform",
      `translate(${view.x - base.x * zoom} ${view.y - base.y * zoom}) scale(${zoom})`,
    );
  }
  function interacting(value: boolean) {
    container.current?.setAttribute("data-interacting", String(value));
  }
  function finish(view: MemoryView) {
    paint(view);
    setViewport(view);
    interacting(false);
  }
  function move(view: MemoryView, animate = false) {
    cancelAnimationFrame(frame.current);
    if (!animate || options.current.reduced) {
      finish(view);
      return;
    }
    const from = current.current;
    const started = performance.now();
    interacting(true);
    const tick = (time: number) => {
      const progress = Math.min(1, (time - started) / 250);
      const eased = 1 - (1 - progress) ** 3;
      paint({
        x: from.x + (view.x - from.x) * eased,
        y: from.y + (view.y - from.y) * eased,
        scale: from.scale + (view.scale - from.scale) * eased,
      });
      if (progress < 1) frame.current = requestAnimationFrame(tick);
      else finish(view);
    };
    frame.current = requestAnimationFrame(tick);
  }
  function zoom(
    factor: number,
    point = { x: options.current.size.width / 2, y: options.current.size.height / 2 },
  ) {
    const from = current.current;
    const scale = Math.max(
      options.current.fit.scale * 0.6,
      Math.min(options.current.fit.scale * 4, from.scale * factor),
    );
    move({
      scale,
      x: point.x - ((point.x - from.x) * scale) / from.scale,
      y: point.y - ((point.y - from.y) * scale) / from.scale,
    });
  }
  const actions = useRef({ move, zoom });
  actions.current = { move, zoom };
  useLayoutEffect(() => {
    cancelAnimationFrame(frame.current);
    pointers.current.clear();
    gesture.current = null;
    finish(fit);
  }, [fit]);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("svg.memory-graph")) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      actions.current.zoom(Math.exp(-event.deltaY * 0.0015), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", wheel);
      cancelAnimationFrame(frame.current);
    };
  }, [container]);
  function position(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function snapshot(moved: boolean) {
    const [a, b] = [...pointers.current.values()];
    if (!a) {
      gesture.current = null;
      return;
    }
    gesture.current = {
      center: b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a,
      distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
      view: current.current,
      moved,
    };
  }
  function end(event: ReactPointerEvent<SVGSVGElement>, cancelled = false) {
    if (!pointers.current.has(event.pointerId)) return;
    const start = gesture.current;
    cancelAnimationFrame(frame.current);
    // Flush the last coalesced move before hit testing or bounding the viewport.
    paint(current.current);
    pointers.current.delete(event.pointerId);
    if (pointers.current.size) {
      snapshot(true);
      return;
    }
    gesture.current = null;
    if (!cancelled && start && !start.moved) {
      const point = position(event),
        previous = lastTap.current;
      if (
        previous &&
        performance.now() - previous.time < 300 &&
        Math.hypot(previous.point.x - point.x, previous.point.y - point.y) < 24
      ) {
        lastTap.current = null;
        zoom(1.5, point);
      } else {
        lastTap.current = { point, time: performance.now() };
        finish(current.current);
        options.current.onTap(point, current.current);
      }
    } else {
      const { points, size, bottom } = options.current;
      const bounded = constrainMemoryView(current.current, points, size, bottom);
      if (bounded.x === current.current.x && bounded.y === current.current.y) finish(bounded);
      else move(bounded, true);
    }
  }
  return {
    world,
    viewport,
    current,
    move,
    zoom,
    handlers: {
      onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
        if (event.button !== 0) return;
        cancelAnimationFrame(frame.current);
        pointers.current.set(event.pointerId, position(event));
        snapshot(pointers.current.size > 1);
        interacting(true);
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
        const start = gesture.current;
        if (!start || !pointers.current.has(event.pointerId)) return;
        pointers.current.set(event.pointerId, position(event));
        const [a, b] = [...pointers.current.values()];
        if (!a) return;
        const center = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
        const distance = b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
        const threshold = event.pointerType === "touch" ? 10 : 3;
        if (b || Math.hypot(center.x - start.center.x, center.y - start.center.y) > threshold)
          start.moved = true;
        if (!start.moved) return;
        const base = options.current.fit.scale;
        const scale = Math.max(
          base * 0.6,
          Math.min(base * 4, start.view.scale * (start.distance ? distance / start.distance : 1)),
        );
        current.current = {
          scale,
          x: center.x - ((start.center.x - start.view.x) * scale) / start.view.scale,
          y: center.y - ((start.center.y - start.view.y) * scale) / start.view.scale,
        };
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => paint(current.current));
      },
      onPointerUp: (event: ReactPointerEvent<SVGSVGElement>) => end(event),
      onPointerCancel: (event: ReactPointerEvent<SVGSVGElement>) => end(event, true),
      onLostPointerCapture: (event: ReactPointerEvent<SVGSVGElement>) => end(event, true),
    },
  };
}
