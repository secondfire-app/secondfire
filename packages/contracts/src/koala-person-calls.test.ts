import { expect, it } from "vitest";
import { appContract } from "./rpc/app-contract.js";
import { threadSendInput } from "./threads/thread-send.js";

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

it("keeps normal send identifiers required, with one explicit person-only receipt", () => {
  const schema = appContract.threads.send["~orpc"].outputSchema!;
  expect(schema.safeParse({ runId: null, taskId: null, seq: 1, runIds: [] }).success).toBe(false);
  expect(schema.safeParse({ runId: "", taskId: "", seq: 1, runIds: [] }).success).toBe(false);
  expect(
    schema.safeParse({ personCallOnly: true, runId: "", taskId: "", seq: 1, runIds: [] }).success,
  ).toBe(true);
  expect(schema.parse({ runId: "run", taskId: "task", seq: 1 })).toEqual({
    runId: "run",
    taskId: "task",
    seq: 1,
  });
});
