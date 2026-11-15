import { describe, expect, it } from "vitest";
import { bindComposerMention, composerMentionsForPrompt } from "./composer-mention-bindings.js";
import {
  buildComposerMentionOptions,
  resolveComposerSendPlan,
  toThreadMentionPayload,
} from "./composer-mentions.js";

describe("Koala person mentions", () => {
  it("offers space members after bots, excluding the sender", () => {
    const options = buildComposerMentionOptions({
      query: "",
      bots: [{ id: "bot", name: "Ada" }],
      groups: [],
      routines: [],
      connectors: [],
      currentUserId: "self",
      people: [
        { userId: "self", name: "Me", image: null },
        { userId: "ada", name: "Ada", image: "/ada.png" },
      ],
    });
    expect(options.map(({ kind, id }) => ({ kind, id }))).toEqual([
      { kind: "bot", id: "bot" },
      { kind: "user", id: "ada" },
    ]);
    expect(options[1]).toMatchObject({ name: "Ada", image: "/ada.png" });
  });
  it("sends the chosen identity and exact occurrence even with duplicate names", () => {
    const first = bindComposerMention(
      "@",
      { start: 0, end: 1, query: "" },
      { kind: "user", id: "ada-one", name: "Ada" },
      [],
    );
    const second = bindComposerMention(
      `${first.text}@`,
      { start: 5, end: 6, query: "" },
      { kind: "user", id: "ada-two", name: "Ada" },
      first.bindings,
    );
    expect(
      toThreadMentionPayload(composerMentionsForPrompt(second.text, null, second.bindings)),
    ).toEqual([
      { kind: "user", id: "ada-one", ranges: [{ start: 0, end: 4 }] },
      { kind: "user", id: "ada-two", ranges: [{ start: 5, end: 9 }] },
    ]);
  });
  it("keeps person offsets when action chips and whitespace are removed", () => {
    const plan = resolveComposerSendPlan({
      text: "  @Team   @Ada @Ada",
      mentions: [
        { kind: "group", id: "team", name: "Team", ranges: [{ start: 2, end: 7 }] },
        { kind: "user", id: "second", name: "Ada", ranges: [{ start: 15, end: 19 }] },
      ],
      hasAttachments: false,
    });
    expect(plan.trimmed).toBe("@Ada @Ada");
    expect(plan.mentionPayload).toEqual([
      { kind: "user", id: "second", ranges: [{ start: 5, end: 9 }] },
    ]);
  });
});

it("keeps people reachable when more than ten agents match", async () => {
  const { personAwareMentionOptions } = await import("./koala-person-mentions.js");
  const targets = [
    ...Array.from({ length: 12 }, (_, index) => ({
      kind: "bot" as const,
      id: `bot-${index}`,
      name: `Agent ${index}`,
    })),
    { kind: "user" as const, id: "ada", name: "Ada" },
  ];
  expect(personAwareMentionOptions(targets, "").some((option) => option.id === "ada")).toBe(true);
});

it("keeps identities when the open page prefixes the sent message", async () => {
  const { personMentionsWithPrefix } = await import("./koala-person-mentions.js");
  const { pageReply } = await import("./page-links.js");
  const sent = pageReply("@Ada", [], { id: "p", title: "Plan" });
  expect(
    personMentionsWithPrefix(
      [{ kind: "user", id: "person", ranges: [{ start: 0, end: 4 }] }],
      "@Ada",
      sent.text,
    ),
  ).toEqual([{ kind: "user", id: "person", ranges: [{ start: 15, end: 19 }] }]);
});
