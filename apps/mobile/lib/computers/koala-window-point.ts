/** Where a tap landed on the shown frame, as fractions of the window. */
export function tapPoint(
  tap: { x: number; y: number },
  shown: { width: number; height: number },
): { x: number; y: number } | undefined {
  if (shown.width <= 0 || shown.height <= 0) return;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return { x: clamp(tap.x / shown.width), y: clamp(tap.y / shown.height) };
}
