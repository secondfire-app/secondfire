import { describe, expect, it } from "vitest";
import { koalaJohnnyCalled, koalaJohnnyWithoutPersonMention } from "./koala-johnny-call.js";

/** Koala fork, Johnny (20/11/2026): who calls Johnny, and his own person mention. Invented data. */
describe("koalaJohnnyCalled", () => {
  it.each([
    ["@Johnny il computer non parte", true],
    ["ciao @johnny, guarda qui", true],
    ["@Johnny", true],
    ["@Johnnyx prova", false],
    ["mail@johnny.example", false],
    ["Johnny senza chiocciola", false],
    ["", false],
  ])("%j calls Johnny: %s", (text, called) => {
    expect(koalaJohnnyCalled({ text })).toBe(called);
  });

  it("leaves a message with files a normal message", () => {
    expect(koalaJohnnyCalled({ text: "@Johnny guarda", artifactIds: ["file-1"] })).toBe(false);
  });
});

describe("koalaJohnnyWithoutPersonMention", () => {
  it("drops only Johnny's person mention, so the agent wakes as usual", () => {
    const text = "@Johnny e @Jack, il computer non parte";
    const johnny = { kind: "user", id: "user-johnny", ranges: [{ start: 0, end: 7 }] };
    const jack = { kind: "user", id: "user-jack", ranges: [{ start: 10, end: 15 }] };
    const bot = { kind: "bot", id: "bot-1" };
    expect(
      koalaJohnnyWithoutPersonMention({ text, mentions: [johnny, jack, bot, "connector-1"] }),
    ).toEqual({ text, mentions: [jack, bot, "connector-1"] });
  });

  it("keeps a person mention it cannot place, and the input when nothing changes", () => {
    const input = {
      text: "@Johnny ciao",
      mentions: [{ kind: "user", id: "user-x" }],
    };
    expect(koalaJohnnyWithoutPersonMention(input)).toBe(input);
    const none = { text: "@Johnny ciao" };
    expect(koalaJohnnyWithoutPersonMention(none)).toBe(none);
  });
});
