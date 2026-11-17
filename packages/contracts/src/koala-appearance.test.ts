import { describe, expect, it } from "vitest";
import * as contracts from "./index.js";

const OLD_EARS = ["classiche", "punta", "piccole", "grandi", "basse"] as const;
const OLD_NOSES = [
  "classico",
  "rombo",
  "largo",
  "lungo",
  "triangolo",
  "esagono",
  "scudo",
  "piccolo",
] as const;
const EARS_NOW = {
  classiche: "classiche",
  grandi: "ciuffo",
  punta: "piegate",
  piccole: "alte",
  basse: "piegate",
} as const;
const NOSES_NOW = {
  classico: "classico",
  rombo: "classico",
  largo: "largo",
  lungo: "lungo",
  triangolo: "triangolo",
  esagono: "classico",
  scudo: "triangolo",
  piccolo: "piccolo",
} as const;
describe("Koala appearance: reading what is saved", () => {
  it("reads every one of the forty old pairs as its new shapes, with light fur", () => {
    for (const ears of OLD_EARS) {
      for (const nose of OLD_NOSES) {
        const expected = { ears: EARS_NOW[ears], nose: NOSES_NOW[nose], fur: "chiaro" };
        expect(contracts.readKoalaAppearance({ ears, nose })).toEqual(expected);
        expect(contracts.KoalaAppearanceSchema.parse({ ears, nose })).toEqual(expected);
        expect(contracts.convertKoalaAppearance({ ears, nose })).toEqual(expected);
      }
    }
  });

  it("keeps every new combination as it is, and converting twice changes nothing", () => {
    for (const ears of contracts.KOALA_EARS) {
      for (const nose of contracts.KOALA_NOSES) {
        for (const fur of contracts.KOALA_FURS) {
          const saved = { ears, nose, fur };
          expect(contracts.readKoalaAppearance(saved)).toEqual(saved);
          expect(contracts.convertKoalaAppearance(contracts.convertKoalaAppearance(saved))).toEqual(
            saved,
          );
        }
      }
    }
  });

  it("keeps a fur already saved beside old shapes", () => {
    expect(contracts.readKoalaAppearance({ ears: "basse", nose: "scudo", fur: "medio" })).toEqual({
      ears: "piegate",
      nose: "triangolo",
      fur: "medio",
    });
  });

  it("rejects invalid or incomplete values at every API write boundary", () => {
    for (const koalaAppearance of [
      { ears: "round", nose: "classico" },
      { ears: "classiche", nose: "hex" },
      { ears: "punta" },
      null,
      "punta/rombo",
    ]) {
      expect(contracts.readKoalaAppearance(koalaAppearance)).toBeUndefined();
      expect(contracts.CreateBotInput.safeParse({ name: "Prova", koalaAppearance }).success).toBe(
        false,
      );
      expect(contracts.UpdateBotInput.safeParse({ botId: "bot-1", koalaAppearance }).success).toBe(
        false,
      );
    }
  });

  it("reads an unknown fur as light and keeps the shapes, instead of dropping the look", () => {
    expect(contracts.readKoalaAppearance({ ears: "piegate", nose: "largo", fur: "scuro" })).toEqual(
      {
        ears: "piegate",
        nose: "largo",
        fur: "chiaro",
      },
    );
    expect(contracts.readKoalaAppearance({ ears: "punta", nose: "rombo", fur: 7 })).toEqual({
      ears: "piegate",
      nose: "classico",
      fur: "chiaro",
    });
    expect(
      contracts.UpdateBotInput.parse({
        botId: "bot-1",
        koalaAppearance: { ears: "alte", nose: "lungo", fur: "scuro" },
      }).koalaAppearance,
    ).toEqual({ ears: "alte", nose: "lungo", fur: "chiaro" });
  });

  it("hands the API the new format, whichever format the client sent", () => {
    expect(
      contracts.UpdateBotInput.parse({
        botId: "bot-1",
        koalaAppearance: { ears: "punta", nose: "rombo" },
      }).koalaAppearance,
    ).toEqual({ ears: "piegate", nose: "classico", fur: "chiaro" });
    expect(
      contracts.CreateBotInput.parse({
        name: "Prova",
        koalaAppearance: { ears: "alte", nose: "lungo", fur: "medio" },
      }).koalaAppearance,
    ).toEqual({ ears: "alte", nose: "lungo", fur: "medio" });
  });
});

describe("Koala appearance: colors on medium fur", () => {
  it("allows eleven colors on light fur and eight on medium fur", () => {
    const allowed = (fur: contracts.KoalaFur) =>
      contracts.BOT_COLOR_LIST.filter((color) => contracts.koalaFurAllowsColor(fur, color.hex)).map(
        (color) => color.id,
      );
    expect(allowed("chiaro")).toHaveLength(11);
    expect(allowed("medio")).toEqual([
      "white",
      "violet",
      "orange",
      "blue",
      "yellow",
      "brown",
      "red",
      "magenta",
    ]);
  });

  it("recognises a blocked color in its earlier value and with a shape suffix", () => {
    expect(contracts.koalaFurAllowsColor("medio", "#10B981")).toBe(false);
    expect(contracts.koalaFurAllowsColor("medio", "#94a3b8::shape_3")).toBe(false);
    expect(contracts.koalaFurAllowsColor("medio", "#2A92FE")).toBe(true);
    expect(contracts.koalaFurAllowsColor("medio", "data:image/webp;base64,AA")).toBe(true);
  });

  it("returns to light fur and never touches the color", () => {
    const medium = { ears: "alte", nose: "lungo", fur: "medio" } as const;
    expect(contracts.koalaAppearanceForColor(medium, "#00C972")).toEqual({
      ...medium,
      fur: "chiaro",
    });
    expect(contracts.koalaAppearanceForColor(medium, "#2A92FE")).toBe(medium);
  });
});

describe("Koala appearance: twins after the conversion", () => {
  it("moves the later twin to medium fur and leaves the earlier one alone", () => {
    expect(
      contracts.koalaConversionTwins([
        { id: "a", koalaAppearance: { ears: "punta", nose: "rombo" }, color: "#2A92FE" },
        { id: "b", koalaAppearance: { ears: "basse", nose: "esagono" }, color: "#2A92FE" },
        { id: "c", koalaAppearance: { ears: "basse", nose: "esagono" }, color: "#FF781C" },
      ]),
    ).toEqual(["b"]);
  });

  it("leaves twins equal when the color is not allowed on medium fur", () => {
    for (const color of ["#94A3B8", "#00C972", "#1CC3B0"])
      expect(
        contracts.koalaConversionTwins([
          { id: "a", koalaAppearance: { ears: "punta", nose: "rombo" }, color },
          { id: "b", koalaAppearance: { ears: "basse", nose: "esagono" }, color },
        ]),
      ).toEqual([]);
  });

  it("moves only one of three twins: a third one has nowhere left to go", () => {
    expect(
      contracts.koalaConversionTwins([
        { id: "a", koalaAppearance: { ears: "punta", nose: "rombo" }, color: "#2A92FE" },
        { id: "b", koalaAppearance: { ears: "basse", nose: "esagono" }, color: "#2A92FE" },
        { id: "c", koalaAppearance: { ears: "punta", nose: "esagono" }, color: "#2A92FE" },
      ]),
    ).toEqual(["b"]);
  });
});
