import { expect, it } from "vitest";
import type { Slot } from "./plan.js";
import { matchesQuestion, questionFor } from "./readback.prompt.js";

const hours =
  "mezzanotte una due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove venti ventuno ventidue ventitré".split(
    " ",
  );
const minutes =
  "zero cinque dieci quindici venti venticinque trenta trentacinque quaranta quarantacinque cinquanta cinquantacinque".split(
    " ",
  );
it("matches only the right time every five minutes, including day parts and the first day", () => {
  const slots = Array.from({ length: 156 }, (_, i) => {
    const time = new Date(Date.UTC(2030, 0, 1, 8, i * 5)).toISOString().slice(11, 16);
    const slot = { start: `2030-01-01T${time}:00Z`, time, label: "2030-01-01" } as Slot;
    return { slot, question: questionFor(slot, "UTC", true, true, false) };
  });
  for (const [i, { slot }] of slots.entries()) {
    const h = Number(slot.time.slice(0, 2)),
      m = minutes[i % 12];
    const suffix = h < 12 ? "di mattina" : h < 18 ? "del pomeriggio" : "di sera";
    const small = h % 12 || 12;
    for (const clock of [
      `alle ore ${hours[h]} e ${m}`,
      `${small === 1 ? "all’una" : `alle ${hours[small]}`} e ${m} ${suffix}`,
      `alle ${slot.time}`,
    ]) {
      const spoken = `Bene, martedì primo gennaio ${clock}, va bene?`;
      const matching = slots.filter((x) => matchesQuestion(x.question, spoken, x.slot, true));
      expect(
        matching.map((x) => x.slot.time),
        spoken,
      ).toEqual([slot.time]);
    }
  }
});
it("accepts written minutes up to fifty-nine with accented or plain endings", () => {
  for (const [minute, word] of [
    [23, "ventitre"],
    [31, "trentuno"],
    [38, "trentotto"],
    [43, "quarantatré"],
    [51, "cinquantuno"],
    [58, "cinquantotto"],
    [59, "cinquantanove"],
  ] as const) {
    const slot = {
      start: `2030-01-01T10:${minute}:00Z`,
      time: `10:${minute}`,
      label: "2030-01-01",
    } as Slot;
    const spoken = `Martedì primo gennaio alle dieci e ${word}, va bene?`;
    expect(
      matchesQuestion(questionFor(slot, "UTC", true, true, false), spoken, slot, true),
      spoken,
    ).toBe(true);
  }
});
