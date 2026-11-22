import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  koalaJohnnyWrote: vi.fn(),
  koalaJohnnyPassCase: vi.fn(),
  createThreadMessageInTransaction: vi.fn(async () => ({ id: "note-1", seq: 7 })),
  appendEventInTransaction: vi.fn(async () => ({ seq: 41 })),
  koalaJohnnyAnnounceStatus: vi.fn(),
}));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  koalaJohnnyWrote: db.koalaJohnnyWrote,
  koalaJohnnyPassCase: db.koalaJohnnyPassCase,
  createThreadMessageInTransaction: db.createThreadMessageInTransaction,
  appendEventInTransaction: db.appendEventInTransaction,
  koalaJohnnyAnnounceStatus: db.koalaJohnnyAnnounceStatus,
}));

const { KoalaJohnnyChatWaitError } = await import("@rakazo/db");
const { koalaJohnnyAgentMention } = await import("./koala-johnny-agent-mention.js");
const { KOALA_JOHNNY_INSTRUCTION, koalaJohnnyOpenCaseInstruction } = await import(
  "./koala-johnny-call.prompt.js"
);

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the owner wants an agent to call
 * Johnny by writing «@Johnny» in its message, as people do. It counts as call_johnny, with the same
 * limits. Invented data.
 */
function fakeTurn(options: { outside?: boolean; enabled?: boolean } = {}) {
  const notify = vi.fn(async () => {});
  const ctx = {
    deps: {
      koalaJohnnyEnabled: options.enabled ?? true,
      prisma: {
        run: { findFirst: vi.fn(async () => null) },
        attempt: { count: async () => 1 },
        $transaction: async (fn: (tx: unknown) => unknown) => fn({}),
      },
      events: { notify },
    },
    run: {
      id: "run-1",
      userId: "user-1",
      spaceId: "space-1",
      threadId: "thread-1",
      trigger: "user",
      sourceMessageId: "message-1",
    },
    runId: "run-1",
    source: { ownerStartedRun: true },
    state: { koalaOutsideThisTurn: options.outside ?? false },
    trust: { receivedOutsideMessage: async () => false },
    thread: { id: "thread-1", botId: "bot-1", groupId: null },
    bot: { id: "bot-1", name: "Coordinatore di prova" },
  };
  return { ctx, notify };
}

describe("«@Johnny» written by an agent", () => {
  beforeEach(() => {
    db.koalaJohnnyWrote.mockReset().mockResolvedValue(false);
    db.koalaJohnnyPassCase.mockReset().mockResolvedValue({ id: "case-1", already: false });
    db.createThreadMessageInTransaction.mockClear();
    db.koalaJohnnyAnnounceStatus.mockReset().mockResolvedValue({ threadId: "thread-1", seq: 41 });
  });

  // Ritocco del 22/11/2026: the fixed note «Johnny ha ricevuto il messaggio: risponde qui.» is
  // gone. The chat's state line says it, and the agent reads the open case in its context.
  it("calls Johnny like call_johnny and tells the chat its state, without a note", async () => {
    const { ctx, notify } = fakeTurn();
    const text =
      "Matteo, la bozza è pronta.\n\n**@Johnny** il Designer non vede i file di shared/: list_files risponde 404.";
    await expect(koalaJohnnyAgentMention(ctx as never, text)).resolves.toBe("called");
    expect(db.koalaJohnnyPassCase).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ spaceId: "space-1", userId: "user-1" }),
      expect.objectContaining({
        kind: "agent",
        callerBotId: "bot-1",
        chatThreadId: "thread-1",
        summary: expect.stringContaining("list_files risponde 404"),
      }),
    );
    expect(db.koalaJohnnyAnnounceStatus).toHaveBeenCalledWith(
      expect.anything(),
      "space-1",
      "case-1",
    );
    expect(notify).toHaveBeenCalledWith("thread-1", 41);
    expect(db.createThreadMessageInTransaction).not.toHaveBeenCalled();
  });

  it("still counts as called when the chat cannot be told its state", async () => {
    db.koalaJohnnyAnnounceStatus.mockRejectedValue(new Error("database inventato fermo"));
    await expect(koalaJohnnyAgentMention(fakeTurn().ctx as never, "@Johnny aiuto")).resolves.toBe(
      "called",
    );
  });

  it("tells the agent, on its later turns, that the chat has an open case for Johnny", () => {
    const line = koalaJohnnyOpenCaseInstruction({ open: true, offered: true });
    expect(line).toMatch(/caso aperto per Johnny/);
    expect(line).toMatch(/Non chiamarlo di nuovo/);
    expect(line).toMatch(/risponde in questa chat/);
    // Nothing without an open case, and nothing for an agent that cannot call Johnny.
    expect(koalaJohnnyOpenCaseInstruction({ open: false, offered: true })).toBeUndefined();
    expect(koalaJohnnyOpenCaseInstruction({ open: true, offered: false })).toBeUndefined();
    expect(line).not.toMatch(/\b(claude|gpt|grok|gemini|llama|anthropic|openai|xai)\b/i);
  });

  it("does nothing without the word, with Johnny off, or for an e-mail address", async () => {
    for (const [text, enabled] of [
      ["Ho finito la bozza.", true],
      ["@Johnny guarda qui", false],
      ["scrivi a support@johnny.example", true],
      ["Per chiamarlo uso call_johnny. Scrivere @Johnny invece vale per le persone.", true],
      ["Le persone scrivono `@Johnny` nel messaggio.", true],
    ] as const) {
      const { ctx } = fakeTurn({ enabled });
      await expect(koalaJohnnyAgentMention(ctx as never, text)).resolves.toBe("none");
    }
    expect(db.koalaJohnnyPassCase).not.toHaveBeenCalled();
  });

  it("never in answer to Johnny, never after outside content", async () => {
    db.koalaJohnnyWrote.mockResolvedValue(true);
    await expect(koalaJohnnyAgentMention(fakeTurn().ctx as never, "@Johnny grazie")).resolves.toBe(
      "answers_johnny",
    );
    db.koalaJohnnyWrote.mockResolvedValue(false);
    await expect(
      koalaJohnnyAgentMention(fakeTurn({ outside: true }).ctx as never, "@Johnny aiuto"),
    ).resolves.toBe("outside");
    expect(db.koalaJohnnyPassCase).not.toHaveBeenCalled();
  });

  it("keeps the 10 minutes of the chat: no case, nothing told to the chat", async () => {
    db.koalaJohnnyPassCase.mockRejectedValue(new KoalaJohnnyChatWaitError());
    await expect(koalaJohnnyAgentMention(fakeTurn().ctx as never, "@Johnny aiuto")).resolves.toBe(
      "chat_wait",
    );
    expect(db.koalaJohnnyAnnounceStatus).not.toHaveBeenCalled();
    expect(db.createThreadMessageInTransaction).not.toHaveBeenCalled();
  });

  it("is in the system context, with its limits", () => {
    expect(KOALA_JOHNNY_INSTRUCTION).toMatch(/scrivendo «@Johnny» nel tuo messaggio/);
    expect(KOALA_JOHNNY_INSTRUCTION).toMatch(/ogni 10 minuti/);
    expect(KOALA_JOHNNY_INSTRUCTION).toMatch(/contenuto esterno/);
  });
});
