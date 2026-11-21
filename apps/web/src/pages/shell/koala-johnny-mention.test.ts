import type { ComposerMention } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { koalaJohnnyFirst } from "./koala-johnny-mention";

// Koala fork, collaudo 21/11/2026 (point 1): «@» lists the space's people in join order, so the
// owner came first and Johnny second. Johnny is who a person calls for help: first person.
const person = (id: string, name: string): ComposerMention => ({ kind: "user", id, name });
const bot = (id: string, name: string): ComposerMention => ({ kind: "bot", id, name });

describe("koalaJohnnyFirst", () => {
  const options = [
    bot("b1", "Amministrazione"),
    bot("b2", "Legale"),
    person("u1", "Matteo"),
    person("u2", "Johnny"),
    person("u3", "Jack"),
  ];

  it("puts Johnny before every other person, the rest in their order", () => {
    expect(koalaJohnnyFirst(options, true).map((option) => option.name)).toEqual([
      "Amministrazione",
      "Legale",
      "Johnny",
      "Matteo",
      "Jack",
    ]);
  });

  it("leaves the list as it is while Johnny is off, or with nobody called Johnny", () => {
    expect(koalaJohnnyFirst(options, false)).toBe(options);
    const without = options.filter((option) => option.name !== "Johnny");
    expect(koalaJohnnyFirst(without, true)).toBe(without);
  });

  it("knows Johnny whatever the case, and never moves an agent called Johnny", () => {
    const named = [person("u1", "Matteo"), bot("b9", "Johnny"), person("u2", " johnny ")];
    expect(koalaJohnnyFirst(named, true).map((option) => option.id)).toEqual(["u2", "u1", "b9"]);
  });
});
