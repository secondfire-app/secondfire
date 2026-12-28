import type { LogoAvatarActivity } from "@secondfire/core";
import { flameArt, flameShapes } from "@secondfire/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { flameGesture, flamePose } from "./flame-motion.js";

type Listener = (now: number) => void;
const listeners = new Set<Listener>();
let request: number | undefined;
function advance(now: number) {
  request = undefined;
  for (const listener of listeners) listener(now);
  if (listeners.size) request = requestAnimationFrame(advance);
}
function remove(listener: Listener) {
  listeners.delete(listener);
  if (!listeners.size && request !== undefined) {
    cancelAnimationFrame(request);
    request = undefined;
  }
}

export function useFlame({
  color,
  identity,
  size,
  activity = "idle",
  moving,
  paused,
  preview = false,
}: {
  color: string;
  identity?: string;
  size: number;
  activity?: LogoAvatarActivity;
  moving: boolean;
  paused: boolean;
  preview?: boolean;
}) {
  const art = useMemo(() => flameArt(color, identity, size), [color, identity, size]);
  const { shape, units } = art;
  const [frame, setFrame] = useState<{ shape: number; pose: ReturnType<typeof flamePose> }>();
  const last = useRef<LogoAvatarActivity>("idle");
  const settled = useRef<number | undefined>(undefined);
  const enabled = moving && !paused && size >= 24;
  useEffect(() => {
    const gesture = flameGesture(activity, last.current, preview);
    last.current = activity;
    const from = preview && settled.current !== shape ? settled.current : undefined;
    settled.current = undefined;
    if (!enabled || gesture === "idle") {
      setFrame(undefined);
      return;
    }
    let start: number | undefined;
    let tick = -1;
    function draw(now: number) {
      start ??= now;
      const elapsed = now - start;
      const next = Math.floor((elapsed * 24) / 1000);
      if (tick === next) return;
      tick = next;
      const pose = flamePose(gesture, elapsed, units, from);
      if (!pose) {
        if (preview) settled.current = shape;
        remove(draw);
      }
      setFrame({ shape, pose });
    }
    listeners.add(draw);
    request ??= requestAnimationFrame(advance);
    return () => remove(draw);
  }, [shape, activity, enabled, preview, units]);
  // Start clipped on the first paint, before the clock receives its first frame.
  const pose = !enabled
    ? undefined
    : frame?.shape === shape
      ? frame.pose
      : preview
        ? flamePose("arrive", 0, units, frame?.pose ? undefined : frame?.shape)
        : undefined;
  const previous = pose?.outgoing === undefined ? undefined : flameShapes[pose.outgoing];
  return { ...art, ...(units === 24 ? previous?.compact : previous?.full), ...pose };
}
