import { notificationAvatarSource } from "@rakazo/core";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar.js";

type Attributes = Record<string, string>;

function tags(svg: string, name: string): Attributes[] {
  return Array.from(svg.matchAll(new RegExp(`<${name}\\b([^>]*)>`, "g")), (tag) =>
    Object.fromEntries(
      Array.from(tag[1]!.matchAll(/([\w-]+)="([^"]*)"/g), (attribute) => [
        attribute[1]!,
        attribute[2]!,
      ]),
    ),
  );
}

it.each<[string, { color: string; avatarSet?: "rakazo" }]>([
  ["organic", { color: "#14b8a6" }],
  ["shipped shape", { color: "#8B5CF6::shape_3" }],
  ["rakazo", { color: "#14b8a6", avatarSet: "rakazo" }],
])("draws the %s notification portrait as the chat's koala", (_, avatar) => {
  const bot = {
    id: "agent-1",
    koalaAppearance: { ears: "ciuffo", nose: "largo", fur: "chiaro" } as const,
    ...avatar,
  };
  const source = notificationAvatarSource(bot);
  const portrait = decodeURIComponent(source.slice(source.indexOf(",") + 1));
  const chat = renderToString(
    <BotAvatar
      color={bot.color}
      identity={bot.id}
      avatarSet={bot.avatarSet}
      koalaAppearance={bot.koalaAppearance}
      size={96}
      activity="idle"
    />,
  );

  const [svg] = tags(portrait, "svg");
  expect(tags(chat, "svg")).toContainEqual(expect.objectContaining({ viewBox: svg!.viewBox }));
  // Same facets: the portrait lists them one by one, the chat joins those of one tone.
  const chatPaths = tags(chat, "path").map((path) => path.d!.replaceAll("L", " "));
  for (const polygon of tags(portrait, "polygon")) {
    const outline = `M${polygon.points!.replaceAll(",", " ")}Z`;
    expect(chatPaths.some((d) => d.includes(outline))).toBe(true);
  }
  expect(tags(portrait, "polygon").length).toBeGreaterThan(40);
  expect(tags(portrait, "rect")[0]!.fill).toBe("#0B0B0B");
  expect(tags(chat, "stop").map((stop) => stop["stop-color"])).toEqual(
    tags(portrait, "stop").map((stop) => stop["stop-color"]),
  );
  expect(tags(chat, "ellipse")).toHaveLength(1);
  expect(tags(portrait, "ellipse")).toHaveLength(1);
  // The eyes and the light on the nose: the same shapes, in the same place, as in the chat.
  const shapes = (svg: string) =>
    [
      ...tags(svg, "rect").filter((rect) => rect.width === "3" || rect.width === "3.00"),
      ...tags(svg, "ellipse"),
    ].map(({ x, y, width, height, rx, ry, cx, cy, fill, opacity }) => ({
      x: Number(x ?? cx),
      y: Number(y ?? cy),
      width: Number(width ?? rx),
      height: Number(height ?? ry),
      rx: Number(rx),
      fill,
      opacity,
    }));
  expect(shapes(portrait)).toHaveLength(3);
  expect(
    shapes(portrait)
      .slice(0, 2)
      .map((eye) => eye.fill),
  ).toEqual(["#0B0B0B", "#0B0B0B"]);
  expect(shapes(portrait)).toEqual(shapes(chat));
});
