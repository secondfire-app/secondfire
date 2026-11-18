import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { KoalaAppearance } from "@rakazo/contracts";
import { BOT_COLORS, KOALA_EARS, KOALA_FURS, KOALA_NOSES } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  KOALA_FUR_TONES,
  KOALA_PLAIN_BELOW,
  koalaDrawing,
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

  it("falls back to light fur when the color is not allowed on medium fur", () => {
    // Brown too (decision 25): on medium fur its nose vanishes into the grey head.
    for (const color of ["#94A3B8", "#00C972", "#1CC3B0", "#A27952"]) {
      const drawing = koalaDrawing({ ...base, fur: "medio" }, color);
      expect(drawing.appearance.fur).toBe("chiaro");
      expect(drawing.head[0]!.fill).toBe(KOALA_FUR_TONES.chiaro.t1);
    }
    expect(koalaDrawing({ ...base, fur: "medio" }, BLUE).head[0]!.fill).toBe(
      KOALA_FUR_TONES.medio.t1,
    );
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
