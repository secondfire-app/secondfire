import { describe, expect, it } from "vitest";
import {
  KOALA_FEMALE_NAMES,
  KOALA_MALE_NAMES,
  koalaNameGender,
  koalaNameIdeasPage,
  koalaRoleIsFeminine,
  koalaSeededRandom,
  koalaTakenListNames,
  suggestKoalaAgentName,
  suggestKoalaAgentNames,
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

// Koala fork, nome dalla scheda (22/11/2026): a handful of names to choose from, in the name sheet,
// under the name on the card and beside a role that changes.
describe("suggestKoalaAgentNames", () => {
  const genders = (names: readonly string[]) => ({
    women: names.filter((name) => koalaNameGender(name) === "female").length,
    men: names.filter((name) => koalaNameGender(name) === "male").length,
  });

  it("gives distinct names nobody in the space has, for every size asked", () => {
    const taken = ["Giulia", "mario ", "Sara Bianchi", "Coordinatore sito web"];
    for (const count of [2, 3, 4, 5, 6]) {
      const names = suggestKoalaAgentNames({ taken, count, random: seeded(count) });
      expect(names).toHaveLength(count);
      expect(new Set(names).size).toBe(count);
      for (const name of names) {
        expect(["giulia", "mario", "sara"]).not.toContain(name.toLowerCase());
        expect(koalaNameGender(name)).not.toBeNull();
      }
    }
  });

  it("is balanced between women's and men's names", () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const count of [2, 3, 4, 5, 6]) {
        const { women, men } = genders(
          suggestKoalaAgentNames({
            taken: ["Mario", "Luca", "Paolo"],
            count,
            random: seeded(seed),
          }),
        );
        expect(women + men).toBe(count);
        expect(Math.abs(women - men)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("starts with a woman's name for a role that names a woman, else from the side the space has less of", () => {
    for (const seed of [1, 2, 3]) {
      const random = seeded(seed);
      const first = (taken: string[], role: string) =>
        koalaNameGender(suggestKoalaAgentNames({ taken, role, random })[0]!);
      expect(first(["Giulia", "Sara"], "Redattrice")).toBe("female");
      // «Coordinatore» is how the job is called: the space decides, here it has more women.
      expect(first(["Giulia", "Sara"], "Coordinatore")).toBe("male");
      expect(first(["Mario", "Luca"], "Coordinatore")).toBe("female");
      expect(first(["Mario", "Luca"], "Marketing")).toBe("female");
    }
  });

  it("reads a woman's role from its word only when the word says it", () => {
    for (const role of ["Redattrice", "Coordinatrice del sito", "Segretaria", " dottoressa "])
      expect(koalaRoleIsFeminine(role), role).toBe(true);
    for (const role of [
      "Coordinatore",
      "Sviluppatore",
      "Marketing",
      "Contabilità",
      "Assistenza clienti",
      "Ricerca",
      "Legale",
      "",
    ])
      expect(koalaRoleIsFeminine(role), role).toBe(false);
  });

  it("gives the same names for the same seed, and others on the next page", () => {
    const input = { taken: ["Giulia"], role: "Designer", count: 6 };
    const first = suggestKoalaAgentNames({ ...input, random: koalaSeededRandom("agent-1:0") });
    const again = suggestKoalaAgentNames({ ...input, random: koalaSeededRandom("agent-1:0") });
    expect(again).toEqual(first);
    const more = suggestKoalaAgentNames({
      ...input,
      avoid: first,
      random: koalaSeededRandom("agent-1:1"),
    });
    expect(more).toHaveLength(6);
    for (const name of more) expect(first).not.toContain(name);
  });

  it("comes back to names already shown only when no other is free, and never to a taken one", () => {
    const all = [...KOALA_FEMALE_NAMES, ...KOALA_MALE_NAMES];
    const taken = all.slice(0, 96);
    const free = all.slice(96);
    const names = suggestKoalaAgentNames({ taken, avoid: free, count: 6, random: seeded(4) });
    expect(names.length).toBe(4);
    for (const name of names) expect(free).toContain(name);
    const none = suggestKoalaAgentNames({ taken: all, count: 3, random: seeded(4) });
    expect(none).toHaveLength(3);
    for (const name of none) {
      expect(all).not.toContain(name);
      expect(name).toMatch(/ \d+$/);
    }
  });

  it("counts an agent with a surname or a number as its first name", () => {
    expect(koalaTakenListNames(["Giulia Rossi", " mario", "Paolo 2", "Legale", "Jack"])).toEqual([
      "Giulia",
      "Mario",
      "Paolo",
      "Paolo 2",
    ]);
    const names = suggestKoalaAgentNames({
      taken: ["Giulia Rossi"],
      count: 6,
      random: () => 0,
    });
    expect(names).not.toContain("Giulia");
  });

  it("turns the pages of «Altri nomi» without repeating a name, the same for the same agent", () => {
    const input = { taken: ["Giulia", "Mario"], role: "Designer", seed: "agent-1", count: 6 };
    const pages = [0, 1, 2, 3].map((page) => koalaNameIdeasPage({ ...input, page }));
    const all = pages.flat();
    expect(all).toHaveLength(24);
    expect(new Set(all).size).toBe(24);
    expect(all).not.toContain("Giulia");
    expect(all).not.toContain("Mario");
    expect(koalaNameIdeasPage({ ...input, page: 2 })).toEqual(pages[2]);
    expect(koalaNameIdeasPage({ ...input, seed: "agent-2" })).not.toEqual(pages[0]);
  });
});
