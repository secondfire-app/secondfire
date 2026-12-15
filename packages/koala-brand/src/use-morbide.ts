import type { LogoAvatarActivity } from "@rakazo/core";
import { loadMorbideMotion, morbideLook, morbideState, morbideStill } from "@rakazo/core";
import { useEffect, useRef, useState } from "react";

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

export function useMorbide({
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
  const look = morbideLook(color, identity);
  const { shape } = look;
  const [frame, setFrame] = useState<ReturnType<typeof morbideStill>>();
  const playback = useRef<{
    shape: number;
    activity: LogoAvatarActivity;
    state: number;
    source?: number;
    elapsed: number;
  }>(undefined);
  useEffect(() => {
    const last = playback.current;
    const changed = last?.shape !== shape;
    const arrival = preview && changed;
    const play =
      !changed && last.activity === activity
        ? last
        : {
            shape,
            activity,
            state: arrival ? 0 : morbideState(activity, last?.activity ?? "idle"),
            source: last?.shape,
            elapsed: 0,
          };
    playback.current = play;
    if (!moving || size < 24) {
      play.state = morbideState(activity, activity);
      setFrame(undefined);
      return;
    }
    if (paused) return;
    if (play.state === 1 && !preview && size < 64) {
      setFrame(undefined);
      return;
    }
    let cancelled = false;
    let lastTime: number | undefined;
    let previousTick = -1;
    let listener: Listener | undefined;
    void loadMorbideMotion()
      .then(({ pose }) => {
        if (cancelled) return;
        listener = (now) => {
          if (lastTime !== undefined) play.elapsed += now - lastTime;
          lastTime = now;
          const tick = Math.floor((play.elapsed * 24) / 1000);
          if (tick === previousTick) return;
          previousTick = tick;
          const next = pose(shape, play.state, tick, play.source);
          if ((play.state === 5 || play.state === 0) && tick >= next.duration) {
            play.elapsed = 0;
            play.state = 1;
            if (!preview && size < 64) {
              remove(listener!);
              setFrame(undefined);
              return;
            }
          }
          setFrame((old) => (old?.body === next.body && old.eyes === next.eyes ? old : next));
        };
        listeners.add(listener);
        request ??= requestAnimationFrame(advance);
      })
      .catch(() => {
        if (!cancelled) setFrame(undefined);
      });
    return () => {
      cancelled = true;
      if (listener) remove(listener);
    };
  }, [shape, activity, moving, paused, preview, size]);
  return { ...look, ...(moving && frame ? frame : morbideStill(shape, size)) };
}
