import type { ThreadSnapshot } from "@secondfire/contracts";
import { expect, it } from "vitest";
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
