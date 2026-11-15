import { expect, it } from "vitest";
import { threadSendInput } from "./rpc.js";

it("accepts person identities and bounded occurrence offsets", () => {
  const input = {
    botId: "agent",
    text: "@Ada",
    mentions: [{ kind: "user", id: "ada", ranges: [{ start: 0, end: 4 }] }],
  };
  expect(threadSendInput.safeParse(input).success).toBe(true);
  expect(threadSendInput.parse(input).mentions).toEqual(input.mentions);
  expect(
    threadSendInput.safeParse({
      ...input,
      mentions: [{ kind: "user", id: "ada", ranges: [{ start: -1, end: 4 }] }],
    }).success,
  ).toBe(false);
});
