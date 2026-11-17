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

  it("never repeats a look while one is left: 380 agents, 380 looks", () => {
    const roster: { koalaAppearance: contracts.KoalaAppearance; color: string }[] = [];
    for (let index = 0; index < 380; index++) {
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
    expect(looks.size).toBe(380);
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

  it("never gives medium fur to gray, green or aqua, even when every look is taken", () => {
    const roster = contracts.KOALA_EARS.flatMap((ears) =>
      contracts.KOALA_NOSES.map((nose) => ({
        koalaAppearance: { ears, nose, fur: "chiaro" },
        color: "#94A3B8",
      })),
    );
    for (const color of ["#94A3B8", "#00C972", "#1CC3B0"]) {
      const full = roster.map((bot) => ({ ...bot, color }));
      expect(contracts.chooseKoalaAppearance(full, color, Math.random).fur).toBe("chiaro");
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

  it("never proposes medium fur with gray, green or aqua", () => {
    for (let round = 0; round < 300; round++) {
      const { color, koalaAppearance } = contracts.surpriseKoalaLook([], Math.random);
      expect(contracts.koalaFurAllowsColor(koalaAppearance.fur, color)).toBe(true);
    }
  });
});
