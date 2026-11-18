import { validatePersonCallInput } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { sendTargetBotIds, sendThreadMessage } from "./threads/thread-target.js";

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
    const db = {
      spaceMember: {
        findMany: async () => [{ userId: "person", member: { user: { name: "Ada" } } }],
      },
    };
    const result = await validatePersonCallInput(
      db as never,
      { userId: "self", spaceId: "space" } as never,
      {
        text: "@Ada",
        mentions: [person, { kind: "user", id: "self" }, { kind: "user", id: "outsider" }],
      },
    );
    expect(result.people).toEqual([person]);
    const forged = await validatePersonCallInput(
      db as never,
      { userId: "self", spaceId: "space" } as never,
      {
        text: "@Bob",
        mentions: [person],
      },
    );
    expect(forged.people).toEqual([]);
    expect(forged.input.mentions).toEqual([]);
  });
  it("does not wake agents for a person alone, including an agent with the same name", () => {
    expect(sendTargetBotIds(group, { text: "@Ada", mentions: [person] })).toEqual([]);
    expect(sendTargetBotIds(group, { text: "@Ada", mentions: [person] }, "b")).toEqual(["b"]);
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

it.each(["connector", "routine", "group"] as const)(
  "preserves agent routing with a %s and person",
  (kind) => {
    expect(
      sendTargetBotIds(group, { text: "@Ada guarda", mentions: [person, { kind, id: "other" }] }),
    ).toEqual(["a", "b"]);
  },
);
it("preserves everyone routing alongside a person", () => {
  expect(sendTargetBotIds(group, { text: "@Ada @everyone", mentions: [person] })).toEqual([
    "a",
    "b",
  ]);
});
it("leaves an input without people untouched", async () => {
  const input = { text: "hello" };
  expect((await validatePersonCallInput({} as never, {} as never, input)).input).toBe(input);
});

it("replays a person-only receipt and notifies realtime subscribers", async () => {
  const notify = vi.fn(async () => undefined);
  const event = vi
    .fn()
    .mockResolvedValueOnce({ payload: { personCallOnly: true, runIds: [] } })
    .mockResolvedValueOnce({ seq: 42 });
  const result = await sendThreadMessage(
    {
      prisma: {
        message: {
          findUnique: async () => ({ id: "message", seq: 3, runId: null, sourceRuns: [] }),
        },
        event: { findFirst: event },
      },
      events: { notify },
    } as never,
    {} as never,
    { threadId: "chat" } as never,
    { clientNonce: "nonce" },
  );
  expect(result).toMatchObject({ personCallOnly: true, seq: 3, runIds: [] });
  expect(notify).toHaveBeenCalledWith("chat", 42);
});

it("precomputes only boolean model verdicts before routing valid or invalid namesakes", async () => {
  const { personCallModelVerdicts, personCallNeedsModel } = await import(
    "./koala-person-call-send.js"
  );
  let locked = false;
  const runnable = vi.fn(async (id: string) => {
    expect(locked).toBe(false);
    return id === "b";
  });
  const verdicts = await personCallModelVerdicts(["a", "b"], runnable);
  expect(verdicts).toEqual({ a: true, b: false });
  locked = true;
  const input = { text: "@Ada @Bea", mentions: [person, { kind: "bot" as const, id: "b" }] };
  expect(personCallNeedsModel(verdicts, sendTargetBotIds(group, input))).toBe(false);
  expect(
    personCallNeedsModel(
      verdicts,
      sendTargetBotIds(group, { ...input, mentions: [{ kind: "bot", id: "b" }] }),
    ),
  ).toBe(true);
  expect(runnable).toHaveBeenCalledTimes(2);
});

// These routing tests assume a writable conversation; denied access is tested on PostgreSQL.
vi.mock("../../../packages/db/src/koala-chats-guards.js", async (original) => {
  const module = await original<typeof import("../../../packages/db/src/koala-chats-guards.js")>();
  const { withKoalaFullAccessFixture } = await import("@rakazo/db/koala-access-test-support");
  return {
    ...module,
    koalaRequireWritableThread: (...args: Parameters<typeof module.koalaRequireWritableThread>) => {
      args[0] = withKoalaFullAccessFixture(args[0]);
      return module.koalaRequireWritableThread(...args);
    },
  };
});
