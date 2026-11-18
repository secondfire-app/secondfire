// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar.js";
import { KoalaFace } from "./koala-face.js";

const header = readFileSync(path.resolve(import.meta.dirname, "koala-face.tsx"), "utf8").split(
  "\nimport ",
)[0]!;
const render = (html: string) => {
  document.body.innerHTML = html;
  return document.body;
};

/**
 * The names other code builds on (the other look's styles, tests, the greeting in a new
 * chat): each is documented at the top of koala-face.tsx and present in what it draws.
 */
const INTERFACE = [
  ["svg.koala-face.koala-segno.rakazo-logo-avatar", "koala-face"],
  ["svg[data-stato]", "data-stato"],
  ["svg[data-motion]", "data-motion"],
  ["svg[data-paused]", "data-paused"],
  ["svg[data-ears][data-nose][data-fur][data-color]", "data-ears"],
  ["svg > rect:first-child", "rect:first-child"],
  ["g.koala-corpo", "koala-corpo"],
  ['g.koala-corpo > g.koala-ol[data-parte="orecchio-sinistro"]', "koala-ol"],
  ['g.koala-corpo > g.koala-od[data-parte="orecchio-destro"]', "koala-od"],
  ['g.koala-corpo > g[data-parte="testa"]', 'data-parte="testa"'],
  ['g.koala-corpo > g[data-parte="naso"]', 'data-parte="naso"'],
  ['g.koala-occhio[data-parte="occhio-sinistro"] > rect.koala-quadro', "koala-quadro"],
  ['g.koala-occhio[data-parte="occhio-destro"] > path.koala-sorriso', "koala-sorriso"],
] as const;

describe("the koala's drawing as an interface", () => {
  const html = renderToStaticMarkup(
    <KoalaFace size={64} state="saluta" moving className="mine" activity="idle" />,
  );
  it.each(INTERFACE)("draws %s and documents it", (selector, word) => {
    expect(render(html).querySelector(selector)).not.toBeNull();
    expect(header).toContain(word);
  });
  it.each([
    ["data-piccolo", 20],
    ["data-respira", 64],
    ["data-grande", 112],
  ] as const)("documents and sets %s by size", (attribute, size) => {
    expect(header).toContain(attribute);
    expect(renderToStaticMarkup(<KoalaFace size={size} />)).toContain(attribute);
  });
  it("draws the «z» of dorme and the dots of festeggia, documented", () => {
    for (const word of ["koala-z", "koala-puntino", "--koala-angolo", "state"])
      expect(header).toContain(word);
    expect(
      render(renderToStaticMarkup(<KoalaFace size={64} state="dorme" moving />)).querySelectorAll(
        "path.koala-z",
      ),
    ).toHaveLength(2);
    expect(
      render(
        renderToStaticMarkup(<KoalaFace size={64} state="festeggia" moving />),
      ).querySelectorAll("circle.koala-puntino"),
    ).toHaveLength(6);
  });
  it("passes class names and the state through the agent's avatar", () => {
    const markup = renderToStaticMarkup(
      <BotAvatar color="#2A92FE" state="saluta" className="koala-greeting-koala" size={148} />,
    );
    const face = render(markup).querySelector("svg.koala-face.koala-greeting-koala");
    expect(face?.getAttribute("data-stato")).toBe("saluta");
  });
});
