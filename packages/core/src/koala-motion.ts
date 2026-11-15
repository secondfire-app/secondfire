import type { LogoAvatarActivity } from "./logo-avatar-activity.js";

// Exact keyframes and pivots from logo-avatar.css, unchanged since the approved drawing.
const frames: Record<string, readonly (readonly number[])[]> = {
  "fermo-occhio-sinistro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [90.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [94.0, 0.0, 0.0, 0.0, 1.0, 0.1],
    [98.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "fermo-occhio-destro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [90.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [94.0, 0.0, 0.0, 0.0, 1.0, 0.1],
    [98.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "pensa-occhio-sinistro": [
    [0.0, 1.4, -1.0, 0.0, 1.0, 1.0],
    [50.0, -1.4, -1.0, 0.0, 1.0, 1.0],
    [100.0, 1.4, -1.0, 0.0, 1.0, 1.0],
  ],
  "pensa-occhio-destro": [
    [0.0, 1.4, -1.0, 0.0, 1.0, 1.0],
    [50.0, -1.4, -1.0, 0.0, 1.0, 1.0],
    [100.0, 1.4, -1.0, 0.0, 1.0, 1.0],
  ],
  "pensa-orecchio-sinistro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [25.0, 0.0, 0.0, 10.0, 1.0, 1.0],
    [50.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "pensa-orecchio-destro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [50.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [75.0, 0.0, 0.0, -10.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "scrive-testa": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [50.0, 0.0, 1.2, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "scrive-naso": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [50.0, 0.0, 1.2, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "scrive-occhio-sinistro": [
    [0.0, 0.0, 1.0, 0.0, 1.0, 1.0],
    [50.0, 0.0, 2.2, 0.0, 1.0, 1.0],
    [100.0, 0.0, 1.0, 0.0, 1.0, 1.0],
  ],
  "scrive-occhio-destro": [
    [0.0, 0.0, 1.0, 0.0, 1.0, 1.0],
    [50.0, 0.0, 2.2, 0.0, 1.0, 1.0],
    [100.0, 0.0, 1.0, 0.0, 1.0, 1.0],
  ],
  "scrive-orecchio-sinistro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [25.0, 0.0, 0.3, 4.0, 1.0, 1.0],
    [50.0, 0.0, 0.6, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "scrive-orecchio-destro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [50.0, 0.0, 0.6, 0.0, 1.0, 1.0],
    [75.0, 0.0, 0.3, -4.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "errore-testa": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [12.0, -1.6, 0.0, 0.0, 1.0, 1.0],
    [28.0, 1.6, 0.0, 0.0, 1.0, 1.0],
    [44.0, -1.1, 0.0, 0.0, 1.0, 1.0],
    [60.0, 1.1, 0.0, 0.0, 1.0, 1.0],
    [76.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "errore-naso": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [12.0, -1.6, 0.0, 0.0, 1.0, 1.0],
    [28.0, 1.6, 0.0, 0.0, 1.0, 1.0],
    [44.0, -1.1, 0.0, 0.0, 1.0, 1.0],
    [60.0, 1.1, 0.0, 0.0, 1.0, 1.0],
    [76.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [100.0, 0.0, 0.0, 0.0, 1.0, 1.0],
  ],
  "errore-occhio-sinistro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [12.0, -1.6, 0.0, 0.0, 1.0, 0.85],
    [28.0, 1.6, 0.0, 0.0, 1.0, 0.6],
    [44.0, -1.1, 0.0, 0.0, 1.0, 0.55],
    [60.0, 1.1, 0.0, 0.0, 1.0, 0.5],
    [76.0, 0.0, 0.0, 0.0, 1.0, 0.5],
    [100.0, 0.0, 0.0, 0.0, 1.0, 0.5],
  ],
  "errore-occhio-destro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [12.0, -1.6, 0.0, 0.0, 1.0, 0.85],
    [28.0, 1.6, 0.0, 0.0, 1.0, 0.6],
    [44.0, -1.1, 0.0, 0.0, 1.0, 0.55],
    [60.0, 1.1, 0.0, 0.0, 1.0, 0.5],
    [76.0, 0.0, 0.0, 0.0, 1.0, 0.5],
    [100.0, 0.0, 0.0, 0.0, 1.0, 0.5],
  ],
  "errore-orecchio-sinistro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [12.0, -1.6, 0.4, -5.0, 1.0, 1.0],
    [28.0, 1.6, 0.8, -10.0, 1.0, 1.0],
    [44.0, -1.1, 1.2, -16.0, 1.0, 1.0],
    [60.0, 1.1, 1.6, -22.0, 1.0, 1.0],
    [76.0, 0.0, 1.6, -22.0, 1.0, 1.0],
    [100.0, 0.0, 1.6, -22.0, 1.0, 1.0],
  ],
  "errore-orecchio-destro": [
    [0.0, 0.0, 0.0, 0.0, 1.0, 1.0],
    [12.0, -1.6, 0.4, 5.0, 1.0, 1.0],
    [28.0, 1.6, 0.8, 10.0, 1.0, 1.0],
    [44.0, -1.1, 1.2, 16.0, 1.0, 1.0],
    [60.0, 1.1, 1.6, 22.0, 1.0, 1.0],
    [76.0, 0.0, 1.6, 22.0, 1.0, 1.0],
    [100.0, 0.0, 1.6, 22.0, 1.0, 1.0],
  ],
};
export const KOALA_PART_ORIGINS: Record<string, readonly number[]> = {
  "orecchio-sinistro": [12.75, 25.0],
  "orecchio-destro": [43.25, 25.0],
  testa: [28.0, 31.0],
  naso: [28.0, 33.0],
  "occhio-sinistro": [18.4, 30.4],
  "occhio-destro": [37.6, 30.4],
};

/** CSS ease-in-out (0.42, 0, 0.58, 1), evaluated on the native animation thread. */
function ease(progress: number): number {
  "worklet";
  let low = 0;
  let high = 1;
  let t = progress;
  for (let i = 0; i < 16; i++) {
    const x = 3 * (1 - t) * (1 - t) * t * 0.42 + 3 * (1 - t) * t * t * 0.58 + t * t * t;
    if (x < progress) low = t;
    else high = t;
    t = (low + high) / 2;
  }
  return 3 * (1 - t) * t * t + t * t * t;
}

/** The same four poses as web; all active activities except writing/error map to thinking. */
export function koalaPartTransform(
  activity: LogoAvatarActivity,
  part: string,
  milliseconds: number,
  still = false,
) {
  "worklet";
  const state =
    activity === "idle"
      ? "fermo"
      : activity === "writing"
        ? "scrive"
        : activity === "error"
          ? "errore"
          : "pensa";
  const duration =
    state === "fermo" ? 4000 : state === "scrive" ? 800 : state === "errore" ? 700 : 2400;
  const points = frames[`${state}-${part}`];
  if (!points || (still && state !== "errore"))
    return { x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 };
  const progress = still
    ? 100
    : state === "errore"
      ? Math.min((milliseconds / duration) * 100, 100)
      : ((milliseconds % duration) / duration) * 100;
  let start = points[0]!;
  let end = start;
  for (const point of points) {
    end = point;
    if (point[0]! >= progress) break;
    start = point;
  }
  const fraction = end[0] === start[0] ? 0 : (progress - start[0]!) / (end[0]! - start[0]!);
  const eased = fraction <= 0 ? 0 : fraction >= 1 ? 1 : ease(fraction);
  const value = (index: number) =>
    eased === 0
      ? start[index]!
      : eased === 1
        ? end[index]!
        : start[index]! + (end[index]! - start[index]!) * eased;
  return { x: value(1), y: value(2), rotate: value(3), scaleX: value(4), scaleY: value(5) };
}
