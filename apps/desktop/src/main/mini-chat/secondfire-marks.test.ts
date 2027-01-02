import type { ListedBot, ThreadSnapshot } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { rosterForSpace } from "./roster.js";
import { miniTranscript } from "./transcript.js";

it.each([
  ["a reversing mark", "Open \u202Efdp.exe?"],
  ["a code the server drew", "Open \\u{202e}fdp.exe?"],
])("warns before a question that holds %s", (_, text) => {
  const snapshot = {
    botId: "a",
    threadId: "t",
    spaceId: "s",
    messages: [
      {
        id: "m",
        threadId: "t",
        seq: 1,
        role: "bot",
        blocks: [{ kind: "ask", text, status: "pending" }],
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    cursor: 1,
    olderCursor: null,
    run: null,
  } satisfies ThreadSnapshot;
  const { messages } = miniTranscript(snapshot, { userId: "me", streamReplies: true });
  expect(messages[0]!.text).toBe(
    "⚠ Segni invisibili · Invisible characters\nOpen \\u{202e}fdp.exe?",
  );
});

const WARNING = "⚠ Segni invisibili · Invisible characters";

it("shows the marks in a reply with a warning, and leaves an own message as it was sent", () => {
  const text = "Open \u202Efdp.exe";
  const row = {
    threadId: "t",
    createdAt: "2026-01-01T00:00:00Z",
    blocks: [{ kind: "text", text }],
  };
  const snapshot = {
    botId: "a",
    threadId: "t",
    spaceId: "s",
    messages: [
      { ...row, id: "own", seq: 1, role: "user" },
      { ...row, id: "reply", seq: 2, role: "bot" },
    ],
    cursor: 2,
    olderCursor: null,
    run: null,
  } as ThreadSnapshot;
  const { messages } = miniTranscript(snapshot, { userId: "me", streamReplies: true });
  expect(messages.map((message) => message.text)).toEqual([
    text,
    `${WARNING}\nOpen \\u{202e}fdp.exe`,
  ]);
});

const listed = (values: Partial<ListedBot>) =>
  ({ id: "a", name: "Studio", spaceId: "s", threadId: "t", color: "blue", ...values }) as ListedBot;
const rowOf = (values: Partial<ListedBot>) =>
  rosterForSpace([listed(values)], "s", new Map(), 0).get("a");

it("shows the marks in a bot's name", () => {
  expect(rowOf({ name: "Pay\u202Efdp" })?.name).toBe("Pay\\u{202e}fdp");
});

it("shows the marks in a chat's last words, and never half a code", () => {
  expect(rowOf({ preview: "Open \u2067fdp" })?.preview).toBe("Open \\u{2067}fdp");
  expect(rowOf({ preview: `${"A".repeat(155)}\u202Efdp` })?.preview).toBe("A".repeat(155));
  // Whether there is anything to show is still decided on the words as they were written.
  expect(rowOf({ preview: "\u202Et" })?.preview).toBeUndefined();
});
