import { expandHex } from "../bot-avatar-colors.js";
import type { Contour } from "./art.js";
import { flameArt, flameShapes } from "./index.js";

// WidgetKit draws closed polygons. Sample each cubic in the 32-unit master so existing
// widgets can draw the curves without a change to the shared JSON format.
function polygon([start, ...segments]: Contour) {
  const points = [start];
  for (const segment of segments) {
    if (segment.length === 2) {
      points.push(segment);
      continue;
    }
    const [x, y] = points[points.length - 1]!;
    const [ax, ay, bx, by, endX, endY] = segment;
    for (let step = 1; step <= 8; step++) {
      const t = step / 8;
      const u = 1 - t;
      points.push([
        u ** 3 * x + 3 * u ** 2 * t * ax + 3 * u * t ** 2 * bx + t ** 3 * endX,
        u ** 3 * y + 3 * u ** 2 * t * ay + 3 * u * t ** 2 * by + t ** 3 * endY,
      ]);
    }
  }
  // The whole roster travels through the widget's shared preferences as JSON.
  return points.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}

const shapes = new Map<
  number,
  { body: number[][][]; eyes: number[][][]; back?: number[][][]; front?: number[][][] }
>();

export function widgetFlame(bot: { id: string; color: string }) {
  const { color, shape, edge, eyeColor, detail } = flameArt(bot.color, bot.id, 48);
  let paths = shapes.get(shape);
  if (!paths) {
    const { body, eyes, back, front } = flameShapes[shape]!.contours;
    paths = {
      body: [polygon(body)],
      eyes: eyes.map(polygon),
      back: back.length ? back.map(polygon) : undefined,
      front: front.length ? front.map(polygon) : undefined,
    };
    shapes.set(shape, paths);
  }
  return {
    color: `#${expandHex(color)}`,
    flame: {
      ...paths,
      detail: Number.parseInt(detail.slice(1), 16),
      outline: Boolean(edge),
      darkEyes: eyeColor !== "#FFFFFF",
      blackEyes: eyeColor === "#000000" || undefined,
    },
  };
}
