import type { ComposerMention } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { koalaAgentRoles, koalaTeamMentions } from "./koala-composer-mentions";

/** Koala fork, nome e ruolo (draft 3): the «@» menu shows each agent's role under its name. */
const bot = (id: string, name: string): ComposerMention => ({
  kind: "bot",
  id,
  name,
  subtitle: "Agente",
});

describe("the @ menu with roles", () => {
  it("puts the role under an agent's name, and nothing for an agent without one", () => {
    const options = koalaAgentRoles(
      [bot("mario", "Mario"), bot("paolo", "Paolo"), { kind: "user", id: "u", name: "Jack" }],
      [
        { id: "mario", koalaRole: "Coordinatore" },
        { id: "paolo", koalaRole: "" },
      ],
    );
    expect(options.map((option) => option.subtitle)).toEqual([
      "Coordinatore",
      undefined,
      undefined,
    ]);
  });

  it("in a team's chat lists the team's agents, then «Tutto il team», then people", () => {
    const everyone: ComposerMention = {
      kind: "everyone",
      id: "everyone",
      name: "Tutto il team",
      subtitle: "2 agenti",
    };
    const options = koalaTeamMentions(
      [
        bot("paolo", "Paolo"),
        { kind: "user", id: "u", name: "Jack" },
        bot("giulia", "Giulia"),
        bot("mario", "Mario"),
      ],
      { memberIds: ["mario", "giulia"], everyone },
    );
    expect(options.map((option) => option.name)).toEqual([
      "Mario",
      "Giulia",
      "Tutto il team",
      "Jack",
    ]);
  });

  it("leaves the menu as it is outside a team's chat", () => {
    const options = [bot("paolo", "Paolo")];
    expect(koalaTeamMentions(options, null)).toEqual(options);
  });
});
