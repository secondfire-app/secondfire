import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { KoalaAppearance } from "@rakazo/contracts";
import { BOT_COLORS, KOALA_EARS, KOALA_FURS, KOALA_NOSES } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  KOALA_COLORLESS_FUR,
  KOALA_DARK_NOSE,
  KOALA_FUR_TONES,
  KOALA_PLAIN_BELOW,
  koalaDrawing,
  koalaFurTones,
  koalaNoseColors,
  koalaSvg,
} from "./koala-forms.js";

const reference = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../assets-koala/koala-definitivo/${name}.svg`, import.meta.url)),
    "utf8",
  );
/** Shapes only, in drawing order: the two unused gradients and the gradient id are not drawing. */
const shapes = (svg: string) =>
  svg
    .replace(/<(radial|linear)Gradient id="[to]\d+".*?<\/\1Gradient>/g, "")
    .replace(/id="n\d*"/, 'id="n"')
    .replace(/url\(#n\d*\)/, "url(#n)")
    .replace(/ (width|height)="(256|96)"/g, "")
    .match(/<(rect|polygon|path|ellipse|stop)[^>]*>/g);
const BLUE = "#2A92FE";
const base: KoalaAppearance = { ears: "classiche", nose: "classico", fur: "chiaro" };

describe("the definitive koala against the designer's reference drawings", () => {
  it.each(KOALA_EARS)("draws ears %s point for point", (ears) => {
    expect(shapes(koalaSvg({ appearance: { ...base, ears }, color: BLUE }))).toEqual(
      shapes(reference(`orecchie-${ears}`)),
    );
  });
  it.each(KOALA_NOSES)("draws nose %s point for point", (nose) => {
    expect(shapes(koalaSvg({ appearance: { ...base, nose }, color: BLUE }))).toEqual(
      shapes(reference(`naso-${nose}`)),
    );
  });
  it.each(KOALA_FURS)("draws fur %s tone for tone", (fur) => {
    expect(shapes(koalaSvg({ appearance: { ...base, fur }, color: BLUE }))).toEqual(
      shapes(reference(`pelo-${fur}`)),
    );
  });
  it("draws the logo: round ears, classic nose, light fur, black and white", () => {
    expect(shapes(koalaSvg({ appearance: base, color: "#FFFFFF" }))).toEqual(
      shapes(reference("logo")),
    );
  });
});

describe("the definitive koala: rules", () => {
  it("draws forty different koalas, each with the same head", () => {
    const drawings = new Set<string>();
    const head = JSON.stringify(koalaDrawing(base, BLUE).head);
    for (const ears of KOALA_EARS)
      for (const nose of KOALA_NOSES)
        for (const fur of KOALA_FURS) {
          const drawing = koalaDrawing({ ears, nose, fur }, BLUE);
          drawings.add(JSON.stringify(drawing));
          if (fur === "chiaro") expect(JSON.stringify(drawing.head)).toBe(head);
          expect(drawing.rightEar).toHaveLength(drawing.leftEar.length);
        }
    expect(drawings.size).toBe(40);
  });

  it("keeps color out of the fur: only gray tones outside the nose", () => {
    for (const color of BOT_COLORS) {
      const drawing = koalaDrawing({ ...base, fur: "medio" }, color);
      for (const facet of [...drawing.leftEar, ...drawing.rightEar, ...drawing.head])
        expect(facet.fill).toMatch(/^#([0-9A-F]{2})\1\1$/);
    }
  });

  // Koala fork (19/11/2026): the nose is dark on the colored koala, so medium fur takes every
  // color; the grey, green, aqua and brown that it once refused draw medium fur too.
  it("keeps medium fur for every color", () => {
    for (const color of ["#94A3B8", "#00C972", "#1CC3B0", "#A27952"]) {
      const drawing = koalaDrawing({ ...base, fur: "medio" }, color);
      expect(drawing.appearance.fur).toBe("medio");
      expect(drawing.head[0]!.fill).toBe(KOALA_FUR_TONES.medio.t1);
      expect(koalaDrawing({ ...base, fur: "medio" }, color, 112, true).head[0]!.fill).toBe(
        koalaFurTones(color, "medio").t1,
      );
    }
  });

  it("below 28 px drops the nose light and draws the tuft in one color", () => {
    for (const ears of KOALA_EARS) {
      const small = koalaDrawing({ ...base, ears }, BLUE, KOALA_PLAIN_BELOW - 1);
      const full = koalaDrawing({ ...base, ears }, BLUE, KOALA_PLAIN_BELOW);
      expect(small.nose.light).toBeUndefined();
      expect(full.nose.light).toBeDefined();
      expect(small.leftEar.map((facet) => facet.points)).toEqual(
        full.leftEar.map((facet) => facet.points),
      );
    }
    const tuft = (size: number) =>
      koalaDrawing(base, BLUE, size)
        .leftEar.slice(-4)
        .map((facet) => facet.fill);
    expect(tuft(28)).toEqual(["#FFFFFF", "#EDEDED", "#FFFFFF", "#EDEDED"]);
    expect(tuft(20)).toEqual(["#FFFFFF", "#FFFFFF", "#FFFFFF", "#FFFFFF"]);
  });

  it("gives a white, black or missing color the soft black nose", () => {
    for (const color of ["#FFFFFF", "#fff", "#0B0B0B", undefined, "not-a-color"])
      expect(koalaNoseColors(color)).toEqual({ top: "#3A3A3A", bottom: "#000000" });
    expect(koalaNoseColors("#94A3B8")).toEqual({ top: "#B4BFCD", bottom: "#7C899B" });
  });

  it.each([20, 28, 36, 44, 48, 64, 112, 128, 148])(
    "at %i px is the reference drawing, apart from the two small-size rules",
    (size) => {
      const drawn = shapes(koalaSvg({ appearance: base, color: BLUE, size }))!;
      const expected = shapes(reference("pelo-chiaro"))!;
      if (size >= KOALA_PLAIN_BELOW) return expect(drawn).toEqual(expected);
      expect(drawn).toHaveLength(expected.length - 1);
      expect(drawn.filter((shape) => shape.startsWith("<ellipse"))).toEqual([]);
      const outline = (list: string[]) =>
        list.filter((shape) => !shape.startsWith("<ellipse")).map((s) => s.split(" fill=")[0]);
      expect(outline(drawn)).toEqual(outline(expected));
    },
  );
});

/**
 * Koala fork, the colored koala (Leonardo, 19 November 2026): his drawings of nine agents at
 * 20 and 32 px, in assets-koala/koala-colorato, with the tones of toni.txt.
 */
describe("the colored koala against the designer's reference drawings", () => {
  const colored = (name: string) =>
    readFileSync(
      fileURLToPath(new URL(`../../../assets-koala/koala-colorato/${name}`, import.meta.url)),
      "utf8",
    );
  const tones = Object.fromEntries(
    colored("toni.txt")
      .trim()
      .split("\n")
      .slice(1)
      .map((line) => line.split("|").map((cell) => cell.trim()))
      .map(([name, t1, t2, t3, t4, t5, c1, c2]) => [name!, { t1, t2, t3, t4, t5, c1, c2 }]),
  );
  const LOOKS: Record<string, [KoalaAppearance["ears"], KoalaAppearance["nose"]]> = {
    arancio: ["ciuffo", "classico"],
    blu: ["piegate", "largo"],
    verde: ["classiche", "triangolo"],
    viola: ["alte", "piccolo"],
    rosso: ["classiche", "classico"],
    turchese: ["ciuffo", "lungo"],
    oro: ["piegate", "piccolo"],
    marrone: ["alte", "largo"],
    "senza-colore": ["classiche", "classico"],
  };
  const cases = Object.entries(LOOKS).flatMap(([name, look]) =>
    [20, 32].map((size) => [name, size, look] as const),
  );

  it.each(cases)("draws %s at %i px as the reference", (name, size, [ears, nose]) => {
    const color = name === "senza-colore" ? "#FFFFFF" : tones[name]!.t2;
    const expected = colored(`koala-${name}-${size}.svg`)
      .trim()
      .replaceAll('id="naso"', 'id="n"')
      .replaceAll("url(#naso)", "url(#n)");
    expect(
      koalaSvg({
        appearance: { ears, nose, fur: "chiaro" },
        color,
        size,
        tile: false,
        colored: true,
      }),
    ).toBe(expected);
  });

  it("takes the seven fur tones from the agent's color, as in toni.txt", () => {
    for (const [name, expected] of Object.entries(tones)) {
      const color = name === "senza-colore" ? undefined : expected.t2;
      expect(koalaFurTones(color, "chiaro")).toEqual(expected);
    }
  });

  it("gives a missing or neutral color the grey fur, and keeps «Slate Silver» its own", () => {
    for (const color of [undefined, "#FFFFFF", "#fff", "#0B0B0B", "#808080", "not-a-color"])
      expect(koalaFurTones(color, "chiaro").t2).toBe(KOALA_COLORLESS_FUR);
    expect(koalaFurTones("#94A3B8", "chiaro").t2).toBe("#94A3B8");
  });

  it("darkens the agent's color by 18% for medium fur before taking the tones", () => {
    expect(koalaFurTones(BLUE, "medio")).toEqual(
      koalaFurTones(
        `#${[0x2a, 0x92, 0xfe]
          .map((c) =>
            Math.round(c * 0.82)
              .toString(16)
              .padStart(2, "0"),
          )
          .join("")}`,
        "chiaro",
      ),
    );
    expect(koalaFurTones(undefined, "medio").t2).not.toBe(KOALA_COLORLESS_FUR);
  });

  it("gives every colored koala the same dark nose, with its light only from 28 px", () => {
    for (const color of BOT_COLORS) {
      const drawing = koalaDrawing(base, color, 32, true);
      expect({ top: drawing.nose.top, bottom: drawing.nose.bottom }).toEqual(KOALA_DARK_NOSE);
      expect(drawing.nose.light?.opacity).toBe(0.3);
      expect(koalaDrawing(base, color, 24, true).nose.light).toBeUndefined();
    }
  });

  it("leaves the white koala of the logo and the icons as it was", () => {
    expect(koalaDrawing(base, BLUE, 32)).toEqual(koalaDrawing(base, BLUE, 32, false));
    expect(koalaDrawing(base, BLUE, 32).head.map((facet) => facet.fill)).toEqual(
      ["t1", "t2", "t2", "t3", "t4", "t3", "t2", "t1"].map(
        (tone) => KOALA_FUR_TONES.chiaro[tone as keyof typeof KOALA_FUR_TONES.chiaro],
      ),
    );
    expect(koalaSvg({ appearance: base, color: BLUE })).toContain(koalaNoseColors(BLUE).top);
  });
});
