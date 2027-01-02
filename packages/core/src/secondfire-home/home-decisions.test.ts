import type { HomeSendReceipt } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import { deferred } from "../primitives/async.test-support.js";
import { homeDecisions, mailboxLabel, returnTimes } from "./home-decisions.js";

const start = {
  recipient: "a@example.com",
  spaceId: "office",
  command: {
    botId: "bot",
    threadId: "thread",
    messageId: "message",
    runId: "run",
    blockIndex: 0,
    approvalEffectId: "effect",
    version: "a".repeat(64),
  },
};
const receipt = (state: HomeSendReceipt["state"]): HomeSendReceipt => ({
  version: start.command.version,
  state,
  serverTime: "2027-01-05T07:00:01.100Z",
  releaseAt: "2027-01-05T07:00:05.000Z",
});

describe("Home undo", () => {
  it("binds two clicks and an immediate cancellation to the same Space and ignores a late reserve", async () => {
    const slow = deferred<HomeSendReceipt>();
    const calls: string[] = [];
    const book = homeDecisions(
      async (space, request) => {
        calls.push([space, request.action, request.version].join("/"));
        return request.action === "reserve" ? slow.promise : receipt("cancelled");
      },
      () => 100,
    );
    const first = book.send(start, "reserve");
    await book.send(start, "reserve");
    await book.send(start, "cancel");
    slow.resolve(receipt("held"));
    await first;
    book.observe(start, receipt("held"));
    expect(calls).toEqual(
      ["reserve", "cancel"].map((action) => `office/${action}/${start.command.version}`),
    );
    expect(book.snapshot().map((line) => line.state)).toEqual(["cancelled"]);
  });
  it("adopts another device’s receipt without reserving or resetting the clock, then ignores stale status", async () => {
    const slow = deferred<HomeSendReceipt>();
    let now = 100;
    const book = homeDecisions(
      async (_, request) => (request.action === "status" ? slow.promise : receipt("cancelled")),
      () => now,
    );
    book.observe(start, receipt("held"));
    now += 900;
    book.observe(start, receipt("held"));
    expect(book.snapshot()[0]?.until).toBe(4000);
    const check = book.send(start, "status");
    await book.send(start, "cancel");
    slow.resolve(receipt("held"));
    await check;
    expect(book.snapshot()[0]?.state).toBe("cancelled");
  });
  it("never promises a failed undo worked or repeats a send after losing a response", async () => {
    const calls: string[] = [];
    const book = homeDecisions(
      async (_, request) => {
        calls.push(request.action);
        if (request.action === "status") return receipt("authorized");
        throw new Error("offline");
      },
      () => 0,
    );
    await book.send(start, "reserve");
    await book.send(start, "reserve");
    await book.send(start, "cancel");
    expect(book.snapshot()[0]?.state).toBe("unknown");
    await book.send(start, "status");
    expect(book.snapshot()[0]?.state).toBe("authorized");
    expect(calls).toEqual(["reserve", "cancel", "status"]);
  });
});

it("shows a complete mailbox even if the display name contains a comma", () => {
  expect(mailboxLabel('"Ari, Example" <ari@example.org>')).toEqual({
    name: "Ari, Example",
    address: "ari@example.org",
  });
  expect(mailboxLabel("a@example.org, b@example.org")).toEqual({
    name: "",
    address: "a@example.org, b@example.org",
  });
});

it("offers only future times and marks reminders that would miss the deadline", () => {
  const date = (hour: number, minute = 0) => new Date(2027, 0, 5, hour, minute);
  expect(returnTimes(date(16, 30), date(18, 30).toISOString())).toEqual([
    { kind: "hour", at: +date(17, 30), tooLate: false },
    { kind: "before", at: +date(18), tooLate: false },
    { kind: "tomorrow", at: +date(32), tooLate: true },
  ]);
  expect(returnTimes(date(17, 1)).map((choice) => choice.kind)).toEqual(["hour", "tomorrow"]);
  expect(
    returnTimes(date(17, 1), date(17, 25).toISOString()).every((choice) => choice.tooLate),
  ).toBe(true);
});

it("rejects a stale click at the deadline even before the screen redraws", async () => {
  let now = 100;
  const calls: string[] = [];
  const book = homeDecisions(
    async (_, request) => {
      calls.push(request.action);
      return receipt("held");
    },
    () => now,
  );
  await book.send(start, "reserve");
  now = 4000;
  await book.send(start, "cancel");
  expect(calls).toEqual(["reserve"]);
  await book.send(start, "status");
  expect(calls).toEqual(["reserve", "status"]);
  expect(book.snapshot()[0]?.until).toBe(4000);
});

it("does not give a new countdown to a late read from a second device", async () => {
  const calls: string[] = [];
  const book = homeDecisions(
    async (_, request) => {
      calls.push(request.action);
      return receipt("authorized");
    },
    () => 6000,
  );
  book.observe(start, receipt("held"), 100);
  await book.send(start, "cancel");
  expect(calls).toEqual([]);
  expect(book.snapshot()[0]?.until).toBe(4000);
});
