import { DEFAULT_COMPUTER_SCREEN } from "./teach-recording.js";

// Only the managed 2x desktop uses this grid. Older images keep native coordinates.
export function modelScreenScale(frame: { width: number; height: number }) {
  return frame.width === DEFAULT_COMPUTER_SCREEN.width * 2 &&
    frame.height === DEFAULT_COMPUTER_SCREEN.height * 2
    ? 2
    : 1;
}

export function modelPoint(point: { x: number; y: number }, scale: 1 | 2) {
  return { x: Math.floor(point.x / scale), y: Math.floor(point.y / scale) };
}
