import { describe, expect, it } from "vitest";
import {
  KOALA_FEMALE_NAMES,
  KOALA_MALE_NAMES,
  koalaNameGender,
  suggestKoalaAgentName,
} from "./koala-agent-names.js";

/** A repeatable sequence instead of Math.random. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

describe("suggestKoalaAgentName", () => {
  it("never proposes a name another agent of the space has", () => {
    const random = seeded(7);
    const space: string[] = [];
    for (let made = 0; made < 90; made += 1) {
      const name = suggestKoalaAgentName({ taken: space, random });
      expect(space.map((taken) => taken.toLowerCase())).not.toContain(name.toLowerCase());
      space.push(name);
    }
    expect(new Set(space).size).toBe(90);
  });

  it("keeps women's and men's names balanced as agents are made", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const random = seeded(seed);
      const space: string[] = [];
      for (let made = 0; made < 40; made += 1) {
        space.push(suggestKoalaAgentName({ taken: space, random }));
        const women = space.filter((name) => koalaNameGender(name) === "female").length;
        const men = space.filter((name) => koalaNameGender(name) === "male").length;
        expect(Math.abs(women - men)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("evens out a space that already leans one way", () => {
    const taken = ["Mario", "Luca", "Paolo", "Sara"];
    for (const seed of [1, 2, 3]) {
      const name = suggestKoalaAgentName({ taken, random: seeded(seed) });
      expect(koalaNameGender(name)).toBe("female");
    }
    expect(koalaNameGender(suggestKoalaAgentName({ taken: ["Giulia"], random: seeded(9) }))).toBe(
      "male",
    );
  });

  it("offers another name, not the one just shown", () => {
    const random = seeded(3);
    const first = suggestKoalaAgentName({ taken: [], random });
    const second = suggestKoalaAgentName({ taken: [], avoid: [first], random });
    expect(second).not.toBe(first);
  });

  it("ignores case and spaces when comparing names, and counts agents with other names as neither", () => {
    const taken = ["  giulia ", "Agente Uno", "Koala Manager"];
    const name = suggestKoalaAgentName({ taken, random: () => 0 });
    expect(name.toLowerCase()).not.toBe("giulia");
    expect(koalaNameGender("Agente Uno")).toBeNull();
  });

  it("still finds a free name when the whole list is taken", () => {
    const taken = [...KOALA_FEMALE_NAMES, ...KOALA_MALE_NAMES];
    const name = suggestKoalaAgentName({ taken, random: () => 0 });
    expect(taken).not.toContain(name);
    expect(name).toMatch(/ 2$/);
  });

  it("has only distinct names, as many women's as men's", () => {
    const all = [...KOALA_FEMALE_NAMES, ...KOALA_MALE_NAMES].map((name) => name.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
    expect(KOALA_FEMALE_NAMES.length).toBe(KOALA_MALE_NAMES.length);
  });
});
