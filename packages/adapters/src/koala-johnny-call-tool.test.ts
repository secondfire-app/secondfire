import { KOALA_JOHNNY_CALL_TOOL } from "@rakazo/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  koalaJohnnyWrote: vi.fn(),
  koalaJohnnyPassCase: vi.fn(),
  koalaJohnnyChatWaiting: vi.fn(async () => false),
  koalaJohnnyAnnounceStatus: vi.fn(),
  koalaJohnnyBridgeConnected: vi.fn(),
}));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  koalaJohnnyWrote: db.koalaJohnnyWrote,
  koalaJohnnyPassCase: db.koalaJohnnyPassCase,
  koalaJohnnyChatWaiting: db.koalaJohnnyChatWaiting,
  koalaJohnnyAnnounceStatus: db.koalaJohnnyAnnounceStatus,
  koalaJohnnyBridgeConnected: db.koalaJohnnyBridgeConnected,
}));

const { KoalaJohnnyChatWaitError, KoalaJohnnyLimitError, KoalaJohnnyLoopError } = await import(
  "@rakazo/db"
);
const { koalaJohnnyCallDefinition, koalaJohnnyCallRefusal, koalaJohnnyCallTools } = await import(
  "./koala-johnny-call-tool.js"
);
const { KOALA_JOHNNY_INSTRUCTION } = await import("./koala-johnny-call.prompt.js");

/** Koala fork, Johnny (20/11/2026): an agent calls Johnny with one small tool. Invented data. */
function fakeTurn(options: { sourceMessageId?: string | null; groupId?: string | null } = {}) {
  const notify = vi.fn(async () => undefined);
  const ctx = {
    deps: {
      events: { notify },
      prisma: {
        run: {
          findFirst: vi.fn(async () => ({
            id: "run-failed",
            createdAt: new Date("2026-11-20T18:00:00Z"),
            error: "Errore inventato",
          })),
        },
      },
    },
    run: {
      id: "run-1",
      userId: "user-1",
      spaceId: "space-1",
      threadId: "thread-1",
      sourceMessageId:
        options.sourceMessageId === undefined ? "message-1" : options.sourceMessageId,
    },
    thread: { botId: options.groupId ? null : "bot-1", groupId: options.groupId ?? null },
    bot: { id: "bot-1", name: "Agente di prova" },
  };
  const call = (args: Record<string, unknown>) =>
    koalaJohnnyCallTools[KOALA_JOHNNY_CALL_TOOL]!(
      ctx as never,
      {
        name: KOALA_JOHNNY_CALL_TOOL,
        args,
        executionId: "call-1",
        finish: async (result: unknown) => result,
      } as never,
    );
  return { ctx, call, notify };
}

describe("call_johnny", () => {
  beforeEach(() => {
    db.koalaJohnnyWrote.mockReset().mockResolvedValue(false);
    db.koalaJohnnyPassCase.mockReset().mockResolvedValue({ id: "case-1", already: false });
    db.koalaJohnnyAnnounceStatus.mockReset().mockResolvedValue({ threadId: "thread-1", seq: 7 });
    db.koalaJohnnyBridgeConnected.mockReset().mockResolvedValue(true);
  });

  // Koala fork, lo stato di Johnny si vede (22/11/2026): the agent hears the true state.
  it("tells the agent the case arrived and the direction is connected", async () => {
    const { call, notify } = fakeTurn();
    expect(await call({ problem: "Il computer non parte." })).toMatchObject({
      called: true,
      caseId: "case-1",
      state: "ricevuto, la regia è collegata",
      bridgeConnected: true,
      say: expect.stringMatching(/risponde in questa chat/),
    });
    // The people of the chat see the line: the chat hears that a case was opened.
    expect(db.koalaJohnnyAnnounceStatus).toHaveBeenCalledWith(
      expect.anything(),
      "space-1",
      "case-1",
    );
    expect(notify).toHaveBeenCalledWith("thread-1", 7);
  });

  it("tells the agent when the direction is not connected, without promising a quick answer", async () => {
    db.koalaJohnnyBridgeConnected.mockResolvedValue(false);
    const { call } = fakeTurn();
    const result = (await call({ problem: "Il computer non parte." })) as { say: string };
    expect(result).toMatchObject({
      called: true,
      state: "ricevuto, la regia non è collegata adesso",
      bridgeConnected: false,
    });
    expect(result.say).toMatch(/non è collegato/);
    expect(result.say).toMatch(/resta in coda/);
  });

  it("says «not connected» when the state cannot be read, and still passes the case", async () => {
    db.koalaJohnnyBridgeConnected.mockRejectedValue(new Error("database inventato fermo"));
    db.koalaJohnnyAnnounceStatus.mockRejectedValue(new Error("database inventato fermo"));
    const { call } = fakeTurn();
    expect(await call({ problem: "x" })).toMatchObject({
      called: true,
      caseId: "case-1",
      bridgeConnected: false,
    });
  });

  it("does not announce a second time a case the person's message already opened", async () => {
    db.koalaJohnnyPassCase.mockResolvedValue({ id: "case-person", already: true });
    const { call, notify } = fakeTurn();
    expect(await call({ problem: "x" })).toMatchObject({
      already: true,
      state: "ricevuto, la regia è collegata",
    });
    expect(db.koalaJohnnyAnnounceStatus).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("passes an agent case for the person whose turn it is, with the agent and its evidence", async () => {
    const { call } = fakeTurn();
    await expect(
      call({
        problem: "Il computer non parte.",
        evidence: "Errore «Computers unavailable» alle 18:00",
        links: ["https://example.test/stato"],
      }),
    ).resolves.toMatchObject({ called: true, caseId: "case-1" });
    expect(db.koalaJohnnyPassCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ spaceId: "space-1", userId: "user-1" }),
      expect.objectContaining({
        kind: "agent",
        callerBotId: "bot-1",
        chatThreadId: "thread-1",
        chatBotId: "bot-1",
        chatGroupId: null,
        sourceRunRef: "run-1",
        sourceMessageRef: "message-1",
        summary: "Il computer non parte.",
        checked:
          "chat di Agente di prova · prove: Errore «Computers unavailable» alle 18:00 · link: https://example.test/stato",
        turnRunRef: "run-failed",
        turnError: "Errore inventato",
      }),
    );
  });

  it("refuses before any approval in a turn that answers Johnny, and only there", async () => {
    const { ctx } = fakeTurn();
    expect(await koalaJohnnyCallRefusal(ctx as never, "call_johnny")).toBeNull();
    db.koalaJohnnyWrote.mockResolvedValue(true);
    expect(await koalaJohnnyCallRefusal(ctx as never, "call_johnny")).toEqual({
      error: expect.stringMatching(/messaggio di Johnny/),
    });
    expect(await koalaJohnnyCallRefusal(ctx as never, "shell")).toBeNull();
    const { ctx: noSource } = fakeTurn({ sourceMessageId: null });
    expect(await koalaJohnnyCallRefusal(noSource as never, "call_johnny")).toBeNull();
  });

  // Collaudo 21/11/2026: a second call from the same chat within 10 minutes asked the person for a
  // yes, then the database refused it. It is refused first, as the answer to Johnny is.
  it("refuses before any approval when the chat called Johnny in the last 10 minutes", async () => {
    const { ctx } = fakeTurn();
    db.koalaJohnnyChatWaiting.mockResolvedValueOnce(true);
    expect(await koalaJohnnyCallRefusal(ctx as never, "call_johnny")).toEqual({
      error: expect.stringMatching(/negli ultimi 10 minuti/),
    });
    expect(db.koalaJohnnyChatWaiting).toHaveBeenCalledWith(
      expect.anything(),
      "space-1",
      "thread-1",
    );
    db.koalaJohnnyChatWaiting.mockResolvedValueOnce(false);
    expect(await koalaJohnnyCallRefusal(ctx as never, "call_johnny")).toBeNull();
  });

  it("never calls Johnny in answer to a message of Johnny", async () => {
    db.koalaJohnnyWrote.mockResolvedValue(true);
    const { call } = fakeTurn();
    const result = (await call({ problem: "Johnny ha risposto." })) as { error: string };
    expect(result.error).toMatch(/messaggio di Johnny/);
    expect(db.koalaJohnnyWrote).toHaveBeenCalledWith(expect.anything(), "message-1");
    expect(db.koalaJohnnyPassCase).not.toHaveBeenCalled();
  });

  it("says when the database refuses: loop, one call per chat in 10 minutes, hourly limit", async () => {
    const { call } = fakeTurn();
    db.koalaJohnnyPassCase.mockRejectedValueOnce(new KoalaJohnnyLoopError());
    expect(await call({ problem: "x" })).toMatchObject({ error: expect.stringMatching(/Johnny/) });
    db.koalaJohnnyPassCase.mockRejectedValueOnce(new KoalaJohnnyChatWaitError());
    expect(await call({ problem: "x" })).toMatchObject({
      error: expect.stringMatching(/ultimi 10 minuti/),
    });
    db.koalaJohnnyPassCase.mockRejectedValueOnce(new KoalaJohnnyLimitError());
    expect(await call({ problem: "x" })).toMatchObject({
      error: expect.stringMatching(/ultima ora/),
    });
  });

  it("tells the agent when the person's «@Johnny» already called him for this message", async () => {
    db.koalaJohnnyPassCase.mockResolvedValue({ id: "case-person", already: true });
    const { call } = fakeTurn();
    expect(await call({ problem: "x" })).toMatchObject({ called: true, already: true });
  });

  it("names a group without its members and works without a source message", async () => {
    const { call } = fakeTurn({ groupId: "group-1", sourceMessageId: null });
    await call({ problem: "Un gruppo non risponde." });
    expect(db.koalaJohnnyWrote).not.toHaveBeenCalled();
    expect(db.koalaJohnnyPassCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        chatGroupId: "group-1",
        checked: "un gruppo",
        sourceMessageRef: null,
      }),
    );
  });

  it.each([
    {},
    { problem: "   " },
    { problem: "x".repeat(601) },
    { problem: "x", links: Array.from({ length: 6 }, (_, i) => `https://example.test/${i}`) },
  ])("rejects invalid input: %o", async (args) => {
    const { call } = fakeTurn();
    expect(await call(args)).toMatchObject({ error: expect.any(String) });
    expect(db.koalaJohnnyPassCase).not.toHaveBeenCalled();
  });

  it("is described in Italian, without model names", () => {
    for (const text of [KOALA_JOHNNY_INSTRUCTION, koalaJohnnyCallDefinition.description]) {
      expect(text).toMatch(/Johnny/);
      expect(text).toMatch(/assistenza tecnica di Koala/);
      expect(text).not.toMatch(/\b(claude|gpt|grok|gemini|llama|anthropic|openai|xai)\b/i);
    }
    expect(KOALA_JOHNNY_INSTRUCTION).toMatch(/errore che non sai risolvere/);
    expect(KOALA_JOHNNY_INSTRUCTION).toMatch(/funzione di Koala non va/);
    expect(KOALA_JOHNNY_INSTRUCTION).toMatch(/problema dell'app/);
    expect(KOALA_JOHNNY_INSTRUCTION).toMatch(
      /Non chiamare mai Johnny in risposta a un suo messaggio/,
    );
  });
});
