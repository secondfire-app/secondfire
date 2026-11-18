import { describe, expect, it } from "vitest";
import {
  bindComposerMention,
  composerMentionsForPrompt,
} from "./composer/composer-mention-bindings.js";
import {
  buildComposerMentionOptions,
  resolveComposerSendPlan,
  toThreadMentionPayload,
} from "./composer/composer-mentions.js";
import { withPersonMentionOptions } from "./koala-person-mentions.js";

describe("Koala person mentions", () => {
  it("offers space members after bots, excluding the sender", () => {
    const options = withPersonMentionOptions(
      buildComposerMentionOptions({
        query: "",
        bots: [{ id: "bot", name: "Ada" }],
        groups: [],
        routines: [],
        connectors: [],
      }),
      [
        { userId: "self", name: "Me", image: null },
        { userId: "ada", name: "Ada", image: "/ada.png" },
      ],
      "self",
    );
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

it("keeps identities when the open page prefixes the sent message", async () => {
  const { personMentionsWithPrefix } = await import("./koala-person-mentions.js");
  const { pageReply } = await import("./messages/page-links.js");
  const sent = pageReply("@Ada", [], { id: "p", title: "Plan" });
  expect(
    personMentionsWithPrefix(
      [{ kind: "user", id: "person", ranges: [{ start: 0, end: 4 }] }],
      "@Ada",
      sent.text,
    ),
  ).toEqual([{ kind: "user", id: "person", ranges: [{ start: 15, end: 19 }] }]);
});

it("shows an email only for people sharing their name with another person or agent", () => {
  const options = withPersonMentionOptions(
    [{ kind: "bot", id: "bot", name: "Ada" }],
    [
      { userId: "one", name: "Ada", image: null, email: "ada@koala.test" },
      { userId: "two", name: "Bea", image: null, email: "bea1@koala.test" },
      { userId: "three", name: "Bea", image: null, email: "bea2@koala.test" },
      { userId: "four", name: "Carla", image: null, email: "carla@koala.test" },
    ],
  );
  expect(options.slice(1).map((option) => option.subtitle)).toEqual([
    "ada@koala.test",
    "bea1@koala.test",
    "bea2@koala.test",
    undefined,
  ]);
});

it("projects a run-free group event without assigning a member or creating activity", async () => {
  const { reduceThreadSnapshot } = await import("./threads/thread-snapshot-events.js");
  const { createLogoAvatarActivityStore } = await import("./avatars/logo-avatar-activity-store.js");
  const event = {
    id: "event",
    threadId: "thread",
    botId: "thread",
    seq: 1,
    type: "thread.message.created" as const,
    createdAt: "2026-11-15T12:00:00.000Z",
    payload: {
      messageId: "message",
      role: "user",
      author: { id: "author", name: "Anna" },
      blocks: [{ kind: "text", text: "@Ada" }],
      personCallOnly: true,
      runIds: [],
    },
  };
  const members = [
    { botId: "a", name: "Ada", status: "idle" },
    { botId: "b", name: "Bea", status: "idle" },
  ];
  const next = reduceThreadSnapshot(
    {
      threadId: "thread",
      botId: "thread",
      messages: [],
      members,
      run: null,
      activeRuns: [],
      cursor: 0,
      olderCursor: null,
    },
    event,
  );
  if (!next) throw new Error("Person event removed the thread snapshot");
  expect(next.members).toEqual(members);
  expect(next.run).toBeNull();
  expect(next.activeRuns).toEqual([]);
  expect(next.messages[0]).toMatchObject({
    role: "user",
    botId: "thread",
    author: { name: "Anna" },
  });
  const activity = createLogoAvatarActivityStore();
  activity.apply("test", event);
  expect(activity.getActivity("a", "idle")).toBe("idle");
  expect(activity.getActivity("b", "idle")).toBe("idle");
});

it("appends people after every existing mention without displacing the original first ten", () => {
  const original = buildComposerMentionOptions({
    query: "",
    bots: [{ id: "bot", name: "Bot" }],
    groups: [{ id: "group", name: "Team" }],
    routines: [{ id: "routine", name: "Daily", botId: "bot", crons: [] }],
    connectors: Array.from({ length: 8 }, (_, n) => ({
      id: `c${n}`,
      name: `App ${n}`,
      authStatus: "connected" as const,
    })),
  });
  const withPeople = withPersonMentionOptions(original, [
    { userId: "ada", name: "Ada", image: null },
  ]);
  expect(withPeople.slice(0, original.length)).toEqual(original);
  expect(withPeople.at(-1)).toMatchObject({ kind: "user", id: "ada" });
  expect(withPeople.slice(0, 10)).toEqual(original.slice(0, 10));
});

it("limits original matches to ten and appends up to five matching people", async () => {
  const { personMentionPickerOptions } = await import("./koala-person-mentions.js");
  const bots = Array.from({ length: 12 }, (_, n) => ({
    kind: "bot" as const,
    id: `bot-${n}`,
    name: `Agent ${n}`,
  }));
  const people = Array.from({ length: 8 }, (_, n) => ({
    kind: "user" as const,
    id: `person-${n}`,
    name: `Persona ${n}`,
  }));
  expect(personMentionPickerOptions([...bots, ...people], "")).toEqual([
    ...bots.slice(0, 10),
    ...people.slice(0, 5),
  ]);
  expect(personMentionPickerOptions([...bots, ...people], "persona 6")).toEqual([people[6]]);
  expect(personMentionPickerOptions(bots, "")).toEqual(bots.slice(0, 10));
});

it("puts the matching people before the agents once something is typed after @", async () => {
  const { personMentionPickerOptions } = await import("./koala-person-mentions.js");
  const bots = Array.from({ length: 12 }, (_, n) => ({
    kind: "bot" as const,
    id: `bot-${n}`,
    name: `Elena ${n}`,
  }));
  const people = Array.from({ length: 8 }, (_, n) => ({
    kind: "user" as const,
    id: `person-${n}`,
    name: `Elena P${n}`,
  }));
  // Same budgets as before: only the order of the two sections changes.
  expect(personMentionPickerOptions([...bots, ...people], "", true)).toEqual([
    ...people.slice(0, 5),
    ...bots.slice(0, 10),
  ]);
  expect(personMentionPickerOptions(bots, "", true)).toEqual(bots.slice(0, 10));
});
