import { expect, it } from "vitest";
import { historyMyChatsAllowed } from "./run-tools-memory.js";

const run = { trigger: "user", threadId: "thread" };
const source = { role: "user", threadId: "thread" };

it("refuses my_chats when the person is not a space insider", () => {
  expect(historyMyChatsAllowed(run, source, false, false)).toBe(false);
  expect(historyMyChatsAllowed(run, source, false, true)).toBe(true);
  expect(historyMyChatsAllowed(run, source, false)).toBe(true);
});
