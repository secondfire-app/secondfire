type Size = { width: number; height: number };

/**
 * Where a tap landed on the frame, as fractions of the window. The frame is
 * drawn with "contain", so taps on the bars around it hit nothing.
 */
export function tapPoint(
  tap: { x: number; y: number },
  box: Size,
  image: Size,
): { x: number; y: number } | undefined {
  if (box.width <= 0 || box.height <= 0 || image.width <= 0 || image.height <= 0) return;
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const x = (tap.x - (box.width - width) / 2) / width;
  const y = (tap.y - (box.height - height) / 2) / height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  return { x, y };
}
