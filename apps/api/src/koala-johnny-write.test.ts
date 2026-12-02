import { ORPCError } from "@orpc/server";
import { MODEL_REQUIRED_SEND_ERROR } from "@rakazo/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testCompanyModelRow } from "../../../packages/adapters/src/koala-access-executor.test-support.js";

const mocks = vi.hoisted(() => ({
  modelSetup: vi.fn(),
  botsRunOwnModels: vi.fn(),
  sendThreadMessage: vi.fn(),
  postQuiet: vi.fn(),
  requireWritable: vi.fn(),
}));
vi.mock("./routes/shared.js", () => ({
  modelSetup: mocks.modelSetup,
  botsRunOwnModels: mocks.botsRunOwnModels,
}));
vi.mock("./threads/thread-target.js", () => ({
  resolveThreadTarget: vi.fn(),
  sendTargetBotIds: (target: { botId: string }) => [target.botId],
  sendThreadMessage: mocks.sendThreadMessage,
}));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  koalaJohnnyPostQuietMessage: mocks.postQuiet,
  koalaRequireWritableThread: mocks.requireWritable,
}));

const { koalaJohnnyAnswerIsQuiet, koalaJohnnyWrite } = await import("./koala-johnny-write.js");

/**
 * Koala fork, Johnny (20/11/2026), third step: what Johnny writes wakes the chat's agent like a
 * person's message; without a model for Johnny's account it stays in the chat quietly. Invented.
 */
function fakeDeps(sent: Array<{ id: string; runId: string | null }>) {
  const findFirst = vi.fn(async () => sent.shift() ?? null);
  const model = { provider: "openai", modelId: "gpt-4o" };
  const readers = ["user-owner", "user-johnny"].map((userId) =>
    testCompanyModelRow({ spaceId: "space-1", userId }, model),
  );
  return {
    deps: {
      prisma: {
        message: { findFirst },
        organizationModelConnection: {
          findFirst: async (args: { where: Record<string, unknown> }) =>
            (await Promise.all(readers.map((reader) => reader.findFirst(args)))).find(Boolean) ??
            null,
        },
        bot: { findMany: vi.fn(async () => [{ id: "bot-1", userId: "user-owner" }]) },
        $transaction: async (work: (tx: unknown) => Promise<unknown>) => work({}),
      },
      events: { notify: vi.fn(async () => undefined) },
      env: { maxAttachmentsPerMessage: 10 },
    } as never,
    findFirst,
  };
}
const actor = { spaceId: "space-1", userId: "user-johnny" } as never;
const target = { kind: "bot", botId: "bot-1", threadId: "thread-1" } as never;

describe("koalaJohnnyWrite", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.modelSetup.mockResolvedValue({ needsModel: false });
    mocks.sendThreadMessage.mockResolvedValue({ seq: 4, runIds: ["run-1"] });
    mocks.postQuiet.mockResolvedValue({ message: { id: "message-quiet" }, eventSeq: 9 });
  });

  it("sends Johnny's words as a message that wakes the agent", async () => {
    const { deps, findFirst } = fakeDeps([]);
    // First lookup: nothing sent yet under this nonce; second: the message just sent.
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "message-1", runId: "run-1" });
    await expect(
      koalaJohnnyWrite(deps, actor, target, "Riprova adesso.", "koala-johnny-answer:case-1"),
    ).resolves.toEqual({ messageId: "message-1", woke: true });
    expect(mocks.sendThreadMessage).toHaveBeenCalledWith(expect.anything(), actor, target, {
      text: "Riprova adesso.",
      clientNonce: "koala-johnny-answer:case-1",
    });
    expect(mocks.postQuiet).not.toHaveBeenCalled();
  });

  it("wakes an agent with its own model even when Johnny's account has none", async () => {
    mocks.modelSetup.mockResolvedValue({ needsModel: true });
    mocks.botsRunOwnModels.mockResolvedValue(true);
    const { deps, findFirst } = fakeDeps([]);
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "message-2", runId: "run-2" });
    expect(await koalaJohnnyWrite(deps, actor, target, "Ciao.", "nonce-2")).toEqual({
      messageId: "message-2",
      woke: true,
    });
  });

  it("wakes the agent on its owner's models when Johnny's account has none", async () => {
    mocks.modelSetup.mockImplementation(async (_deps: unknown, who: { userId: string }) => ({
      needsModel: who.userId !== "user-owner",
      main:
        who.userId === "user-owner"
          ? {
              provider: "openai",
              modelId: "gpt-4o",
              organizationConnectionId: "fixture-company-model",
            }
          : null,
    }));
    mocks.botsRunOwnModels.mockResolvedValue(false);
    const { deps, findFirst } = fakeDeps([]);
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "message-3", runId: "run-3" });
    expect(await koalaJohnnyWrite(deps, actor, target, "Ciao.", "nonce-owner")).toEqual({
      messageId: "message-3",
      woke: true,
    });
    expect(mocks.modelSetup).toHaveBeenLastCalledWith(
      deps,
      expect.objectContaining({ spaceId: "space-1", userId: "user-owner" }),
    );
  });

  it("stays in the chat without waking anyone when no turn can start", async () => {
    mocks.modelSetup.mockResolvedValue({ needsModel: true });
    mocks.botsRunOwnModels.mockResolvedValue(false);
    const { deps } = fakeDeps([]);
    expect(await koalaJohnnyWrite(deps, actor, target, "Ciao.", "nonce-3")).toEqual({
      messageId: "message-quiet",
      woke: false,
    });
    expect(mocks.sendThreadMessage).not.toHaveBeenCalled();
    expect(mocks.requireWritable).toHaveBeenCalledWith({}, actor, "thread-1");
    expect(mocks.postQuiet).toHaveBeenCalledWith(
      {},
      actor,
      { threadId: "thread-1", botId: "bot-1", groupId: null },
      [{ kind: "text", text: "Ciao." }],
      "nonce-3",
    );
  });

  it("falls back to the quiet message when the send finds no model after all", async () => {
    mocks.sendThreadMessage.mockRejectedValue(
      new ORPCError("BAD_REQUEST", { message: MODEL_REQUIRED_SEND_ERROR }),
    );
    const { deps } = fakeDeps([]);
    expect(await koalaJohnnyWrite(deps, actor, target, "Ciao.", "nonce-4")).toMatchObject({
      woke: false,
    });
  });

  it("does not write twice when retried with the same nonce", async () => {
    const { deps } = fakeDeps([{ id: "message-old", runId: "run-old" }]);
    expect(await koalaJohnnyWrite(deps, actor, target, "Ciao.", "nonce-5")).toEqual({
      messageId: "message-old",
      woke: true,
    });
    expect(mocks.sendThreadMessage).not.toHaveBeenCalled();
    expect(mocks.postQuiet).not.toHaveBeenCalled();
  });
});

/**
 * Koala fork, Johnny (21/11/2026), decision of the direction: an answer to a case in a group would
 * wake every agent of the group, one turn each on the owner's subscriptions. In a group it stays
 * quiet like the notices, unless an agent opened the case and waits for it. Invented.
 */
describe("koalaJohnnyAnswerIsQuiet", () => {
  it("keeps the answer to a person's case in a group quiet", () => {
    expect(koalaJohnnyAnswerIsQuiet({ chatGroupId: "group-1", callerBotId: null })).toBe(true);
  });

  // Koala fork, «Johnny segue questa chat» (22/11/2026).
  it("keeps the answer to a message of a followed chat quiet, in an agent's chat too", () => {
    expect(koalaJohnnyAnswerIsQuiet({ kind: "follow", chatGroupId: null, callerBotId: null })).toBe(
      true,
    );
    expect(
      koalaJohnnyAnswerIsQuiet({ kind: "mention", chatGroupId: null, callerBotId: null }),
    ).toBe(false);
  });

  it("wakes the group when an agent opened the case", () => {
    expect(koalaJohnnyAnswerIsQuiet({ chatGroupId: "group-1", callerBotId: "bot-1" })).toBe(false);
  });

  it("wakes the agent of its own chat as before", () => {
    expect(koalaJohnnyAnswerIsQuiet({ chatGroupId: null, callerBotId: null })).toBe(false);
    expect(koalaJohnnyAnswerIsQuiet({ chatGroupId: null, callerBotId: "bot-1" })).toBe(false);
  });
});
