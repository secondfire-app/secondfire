import { describe, expect, it } from "vitest";
import * as contracts from "./index.js";

const sequence = (values: number[]) => {
  let index = 0;
  return () => values[index++ % values.length]!;
};

describe("Koala appearance: assignment", () => {
  it("gives twenty agents of one color twenty different pairs, all light", () => {
    const roster: contracts.KoalaRosterLook[] = [];
    for (let index = 0; index < 20; index++) {
      const koalaAppearance = contracts.chooseKoalaAppearance(roster, "#2A92FE", Math.random);
      expect(koalaAppearance.fur).toBe("chiaro");
      roster.push({ koalaAppearance, color: "#2A92FE" });
    }
    expect(new Set(roster.map((bot) => JSON.stringify(bot.koalaAppearance))).size).toBe(20);
  });

  // Four ears, five noses, two furs, eleven colours; medium fur refuses four colours (decision 25).
  it("never repeats a look while one is left: 360 agents, 360 looks", () => {
    const roster: { koalaAppearance: contracts.KoalaAppearance; color: string }[] = [];
    for (let index = 0; index < 360; index++) {
      const color = contracts.BOT_COLORS[index % contracts.BOT_COLORS.length]!;
      const free = contracts.BOT_COLORS.find((candidate) => {
        const next = contracts.chooseKoalaAppearance(roster, candidate, () => 0);
        return !roster.some(
          (bot) =>
            contracts.koalaLookKey(bot.koalaAppearance, bot.color) ===
            contracts.koalaLookKey(next, candidate),
        );
      });
      const chosen = free ?? color;
      roster.push({
        koalaAppearance: contracts.chooseKoalaAppearance(roster, chosen, sequence([0.3, 0.9, 0.1])),
        color: chosen,
      });
    }
    const looks = new Set(
      roster.map((bot) => contracts.koalaLookKey(bot.koalaAppearance, bot.color)),
    );
    expect(looks.size).toBe(360);
  });

  it("uses medium fur only when the pair and the color are both taken", () => {
    const roster = contracts.KOALA_EARS.flatMap((ears) =>
      contracts.KOALA_NOSES.map((nose) => ({
        koalaAppearance: { ears, nose, fur: "chiaro" },
        color: "#FF781C",
      })),
    );
    expect(contracts.chooseKoalaAppearance(roster, "#FF781C", () => 0).fur).toBe("medio");
    expect(contracts.chooseKoalaAppearance(roster, "#2A92FE", () => 0).fur).toBe("chiaro");
  });

  // Koala fork (19/11/2026): with the dark nose, medium fur is free for the colors it refused.
  it("gives medium fur to gray, green, aqua or brown once every light look is taken", () => {
    const roster = contracts.KOALA_EARS.flatMap((ears) =>
      contracts.KOALA_NOSES.map((nose) => ({
        koalaAppearance: { ears, nose, fur: "chiaro" },
        color: "#94A3B8",
      })),
    );
    for (const color of ["#94A3B8", "#00C972", "#1CC3B0", "#A27952"]) {
      const full = roster.map((bot) => ({ ...bot, color }));
      expect(contracts.chooseKoalaAppearance(full, color, Math.random).fur).toBe("medio");
    }
  });

  it("counts agents saved in the old format through their new shapes", () => {
    const roster = [{ koalaAppearance: { ears: "punta", nose: "rombo" }, color: "#2A92FE" }];
    for (let index = 0; index < 19; index++) {
      const koalaAppearance = contracts.chooseKoalaAppearance(roster, "#2A92FE", Math.random);
      expect(koalaAppearance).not.toMatchObject({ ears: "piegate", nose: "classico" });
      roster.push({ koalaAppearance, color: "#2A92FE" });
    }
  });
});

describe("Koala appearance: «A sorpresa»", () => {
  it("takes a color the company uses least and a look nobody wears with it", () => {
    const roster = contracts.BOT_COLORS.filter((color) => color !== "#FF781C").map((color) => ({
      koalaAppearance: { ears: "piegate", nose: "largo", fur: "chiaro" },
      color,
    }));
    for (let round = 0; round < 20; round++) {
      const surprise = contracts.surpriseKoalaLook(roster, Math.random);
      expect(surprise.color).toBe("#FF781C");
      expect(contracts.koalaFurAllowsColor(surprise.koalaAppearance.fur, surprise.color)).toBe(
        true,
      );
    }
  });

  it("proposes only looks the color allows", () => {
    for (let round = 0; round < 300; round++) {
      const { color, koalaAppearance } = contracts.surpriseKoalaLook([], Math.random);
      expect(contracts.koalaFurAllowsColor(koalaAppearance.fur, color)).toBe(true);
    }
  });
});

describe("Koala appearance: the koala a creation sheet showed", () => {
  const blue = "#2A92FE";
  it("keeps the shown look while it is still one the company would get", () => {
    const shown = { ears: "alte", nose: "lungo", fur: "chiaro" } as const;
    expect(contracts.chooseKoalaAppearance([], blue, () => 0, shown)).toEqual(shown);
  });
  it("replaces it when someone wears it, or when a free light look is left", () => {
    const shown = { ears: "alte", nose: "lungo", fur: "chiaro" } as const;
    const worn = [{ koalaAppearance: shown, color: blue }];
    expect(contracts.chooseKoalaAppearance(worn, blue, () => 0, shown)).not.toEqual(shown);
    // Medium fur with a pair nobody has yet: the free light look comes first.
    const medium = { ears: "ciuffo", nose: "largo", fur: "medio" } as const;
    expect(contracts.chooseKoalaAppearance([], blue, () => 0, medium).fur).toBe("chiaro");
    // Medium fur on green, which medium fur once refused: the same as on any color.
    expect(contracts.chooseKoalaAppearance([], "#00C972", () => 0, medium)).toEqual(
      contracts.chooseKoalaAppearance([], blue, () => 0, medium),
    );
  });
  it("sends a chosen look as chosen, and a shown one as a proposal", () => {
    const look = { ears: "alte", nose: "lungo", fur: "chiaro" } as const;
    expect(contracts.koalaCreationLook(look, true)).toEqual({ koalaAppearance: look });
    expect(contracts.koalaCreationLook(look, false)).toEqual({ koalaAppearanceProposal: look });
    expect(contracts.koalaCreationLook(undefined, false)).toEqual({});
  });
  it("lets the API take the proposal apart from the chosen look", () => {
    const parsed = contracts.CreateBotInput.parse({
      name: "Prova",
      koalaAppearanceProposal: { ears: "punta", nose: "rombo" },
    });
    expect(parsed.koalaAppearance).toBeUndefined();
    expect(parsed.koalaAppearanceProposal).toEqual({
      ears: "piegate",
      nose: "classico",
      fur: "chiaro",
    });
  });
});
