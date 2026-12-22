import { describe, expect, it } from "vitest";
import { resolveGroupTargets } from "./group-mentions.js";

const members = [
  { id: "bot", name: "Giulia Prova" },
  { id: "beta", name: "Beta" },
];
const giulia = { id: "giulia", name: "Giulia" };
const targets = (text: string, person = giulia, explicitMentions: string[] = []) => {
  const { botIds, alertUserIds } = resolveGroupTargets({
    text,
    members,
    people: [person],
    explicitPeople: [person.id],
    explicitMentions,
  });
  return { botIds, alertUserIds };
};

describe("a person selected from the list", () => {
  it.each(["@Giulia Prova a controllare", "(@giulia prova a controllare)", "@Giulia"])(
    "wakes no bot with %s",
    (text) => {
      expect(targets(text)).toEqual({ botIds: [], alertUserIds: ["giulia"] });
    },
  );

  it("keeps the other mentions of the message", () => {
    expect(targets("@Giulia Prova a sentire @Beta").botIds).toEqual(["beta"]);
    expect(targets("@Giulia Prova e @Giulia Prova", giulia, ["bot"]).botIds).toEqual(["bot"]);
    expect(targets("@Giulia Prova a dirlo a @everyone").botIds).toEqual(["bot", "beta"]);
  });

  it("wakes nobody when the person is called Everyone, unless the message also says it", () => {
    const person = { id: "person", name: "Everyone" };
    expect(targets("@Everyone can you check?", person)).toEqual({
      botIds: [],
      alertUserIds: ["person"],
    });
    expect(targets("@Everyone tell @everyone", person).botIds).toEqual(["bot", "beta"]);
  });

  it("leaves a longer name alone when no person was selected", () => {
    expect(
      resolveGroupTargets({ text: "@Giulia Prova a controllare", members, people: [giulia] })
        .botIds,
    ).toEqual(["bot"]);
  });
});
