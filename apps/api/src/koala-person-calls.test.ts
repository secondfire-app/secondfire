import { validPersonMentions } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { sendTargetBotIds } from "./thread-target.js";

const group = {
  kind: "group" as const,
  members: [
    { botId: "a", name: "Ada" },
    { botId: "b", name: "Bea" },
  ],
};
const person = { kind: "user" as const, id: "person", ranges: [{ start: 0, end: 4 }] };
describe("Koala person call routing", () => {
  it("discards outsiders and the sender silently", async () => {
    const db = { spaceMember: { findMany: async () => [{ userId: "person" }] } };
    expect(
      await validPersonMentions(db as never, { userId: "self", spaceId: "space" } as never, [
        person,
        { kind: "user", id: "self" },
        { kind: "user", id: "outsider" },
      ]),
    ).toEqual([person]);
  });
  it("does not wake agents for a person alone, including an agent with the same name", () => {
    expect(sendTargetBotIds(group, { text: "@Ada", mentions: [person] })).toEqual([]);
    expect(sendTargetBotIds(group, { text: "@Ada", mentions: [person] }, "b")).toEqual([]);
  });
  it("wakes only the named agent alongside a person", () => {
    expect(
      sendTargetBotIds(group, { text: "@Ada @Bea", mentions: [person, { kind: "bot", id: "b" }] }),
    ).toEqual(["b"]);
  });
  it("keeps unnamed group and direct chat behavior", () => {
    expect(sendTargetBotIds(group, { text: "Ciao" })).toEqual(["a", "b"]);
    expect(
      sendTargetBotIds({ kind: "bot", botId: "a" }, { text: "@Ada", mentions: [person] }),
    ).toEqual(["a"]);
  });
});
