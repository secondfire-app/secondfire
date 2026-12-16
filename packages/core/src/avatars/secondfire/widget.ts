import { expandHex } from "../bot-avatar-colors.js";
import { flameArt } from "./index.js";

// WidgetKit draws closed polygons. The large masters contain only straight, integer segments.
function contours(path: string) {
  return path
    .trim()
    .split(/\s*(?=M)/)
    .map((part) => {
      let x = 0;
      let y = 0;
      return Array.from(
        part.matchAll(/([MLHVlhv])(-?\d+)(?:\s*(-?\d+))?/g),
        ([, command, a, b]) => {
          switch (command) {
            case "H":
              x = Number(a);
              break;
            case "V":
              y = Number(a);
              break;
            case "h":
              x += Number(a);
              break;
            case "v":
              y += Number(a);
              break;
            case "l":
              x += Number(a);
              y += Number(b);
              break;
            default:
              x = Number(a);
              y = Number(b);
          }
          return [x, y];
        },
      );
    });
}

const shapes = new Map<number, { body: number[][][]; eyes: number[][][] }>();

export function widgetFlame(bot: { id: string; color: string }) {
  const { color, shape, body, eyes, edge, eyeColor } = flameArt(bot.color, bot.id, 48);
  let paths = shapes.get(shape);
  if (!paths) {
    paths = { body: contours(body), eyes: contours(eyes) };
    shapes.set(shape, paths);
  }
  return {
    color: `#${expandHex(color)}`,
    flame: { ...paths, outline: Boolean(edge), darkEyes: eyeColor !== "#FFFFFF" },
  };
}
