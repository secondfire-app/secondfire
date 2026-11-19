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

// Koala fork, the colored koala (Leonardo, 19/11/2026): the nose is dark for everyone, so
// medium fur takes every color and nothing is turned off.
describe("Koala appearance: colors on medium fur", () => {
  it("allows all eleven colors on light and on medium fur", () => {
    expect(contracts.KOALA_MEDIUM_FUR_BLOCKED_COLOR_IDS).toEqual([]);
    for (const fur of contracts.KOALA_FURS)
      expect(
        contracts.BOT_COLOR_LIST.filter((color) => contracts.koalaFurAllowsColor(fur, color.hex)),
      ).toHaveLength(11);
  });

  it("allows the colors medium fur once refused, in their earlier values too", () => {
    for (const color of ["#10B981", "#94a3b8::shape_3", "#A27952", "#8D6E63", "#2A92FE"])
      expect(contracts.koalaFurAllowsColor("medio", color)).toBe(true);
    expect(contracts.koalaFurAllowsColor("medio", "data:image/webp;base64,AA")).toBe(true);
  });

  it("keeps medium fur and never touches the color", () => {
    const medium = { ears: "alte", nose: "lungo", fur: "medio" } as const;
    expect(contracts.koalaAppearanceForColor(medium, "#00C972")).toBe(medium);
    expect(contracts.koalaAppearanceForColor(medium, "#2A92FE")).toBe(medium);
  });
});
