import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ koalaJohnnyWrote: vi.fn(), koalaRunDataLevel: vi.fn() }));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  koalaJohnnyWrote: db.koalaJohnnyWrote,
  koalaRunDataLevel: db.koalaRunDataLevel,
}));

const { koalaJohnnyTaughtContent, koalaJohnnyTaughtNote, koalaJohnnyTeaches } = await import(
  "./koala-johnny-teaching.js"
);

/** Koala fork, Johnny (20/11/2026): what Johnny teaches is saved by the agent itself. Invented. */
function turn(
  options: { author?: string; outside?: boolean; practices?: number; johnnyOn?: boolean } = {},
) {
  return {
    deps: {
      // Koala fork, unione 20/11/2026: Johnny exists only once the installation turns him on.
      ...(options.johnnyOn === false ? {} : { koalaJohnnyEnabled: true }),
      prisma: {
        message: {
          findUnique: vi.fn(async () => ({
            authorUserId: options.author ?? "user-johnny",
            role: "user",
          })),
        },
        $queryRaw: vi.fn(async () =>
          Array.from({ length: options.practices ?? 0 }, (_, i) => ({ practiceId: `p${i}` })),
        ),
      },
    },
    run: { userId: "user-johnny", sourceMessageId: "message-1" },
    runId: "run-1",
    state: { koalaOutsideThisTurn: options.outside ?? false },
    trust: { receivedOutsideMessage: vi.fn(async () => false) },
  } as never;
}

describe("Johnny teaches the agent", () => {
  beforeEach(() => {
    db.koalaJohnnyWrote.mockReset().mockResolvedValue(true);
    db.koalaRunDataLevel.mockReset().mockResolvedValue("privato");
  });

  it("saves the agent's memory without asking in a turn of Johnny with nothing from outside", async () => {
    expect(await koalaJohnnyTeaches(turn(), "remember")).toBe(true);
    expect(await koalaJohnnyTeaches(turn(), "save_memory")).toBe(true);
    // Only the agent's own memory: the space's shared memory and procedures keep their review.
    expect(await koalaJohnnyTeaches(turn(), "save_shared_memory")).toBe(false);
    expect(await koalaJohnnyTeaches(turn(), "skill_create")).toBe(false);
  });

  it("keeps the confirmation with outside content or client data in the turn", async () => {
    expect(await koalaJohnnyTeaches(turn({ outside: true }), "remember")).toBe(false);
    expect(await koalaJohnnyTeaches(turn({ practices: 1 }), "remember")).toBe(false);
    db.koalaRunDataLevel.mockResolvedValue("riservato");
    expect(await koalaJohnnyTeaches(turn(), "remember")).toBe(false);
  });

  it("applies only to a turn Johnny's own message started", async () => {
    db.koalaJohnnyWrote.mockResolvedValue(false);
    expect(await koalaJohnnyTeaches(turn(), "remember")).toBe(false);
    db.koalaJohnnyWrote.mockResolvedValue(true);
    expect(await koalaJohnnyTeaches(turn({ author: "user-other" }), "remember")).toBe(false);
  });

  // Koala fork, unione 20/11/2026: the owner's copy has no Johnny; a memory write never asks.
  it("finds no turn of Johnny while the installation has him off", async () => {
    expect(await koalaJohnnyTeaches(turn({ johnnyOn: false }), "remember")).toBe(false);
    expect(await koalaJohnnyTaughtContent(turn({ johnnyOn: false }), "remember", "Riprova.")).toBe(
      "Riprova.",
    );
    expect(db.koalaJohnnyWrote).not.toHaveBeenCalled();
  });

  it("saves memory from a context without turn state instead of failing", async () => {
    const { state: _state, ...stateless } = turn() as unknown as Record<string, unknown>;
    expect(await koalaJohnnyTaughtContent(stateless as never, "remember", "Nota.")).toMatch(
      /^Nota\. \(insegnato da Johnny il /,
    );
    const { state: _off, ...offStateless } = turn({ johnnyOn: false }) as unknown as Record<
      string,
      unknown
    >;
    expect(await koalaJohnnyTaughtContent(offStateless as never, "remember", "Nota.")).toBe(
      "Nota.",
    );
  });

  it("marks what Johnny taught with the date", async () => {
    expect(koalaJohnnyTaughtNote(new Date("2026-11-20T21:30:00Z"))).toBe(
      "(insegnato da Johnny il 20/11/2026)",
    );
    expect(await koalaJohnnyTaughtContent(turn(), "remember", "Riprova dopo un minuto.  ")).toMatch(
      /^Riprova dopo un minuto\. \(insegnato da Johnny il \d{2}\/\d{2}\/\d{4}\)$/,
    );
    expect(await koalaJohnnyTaughtContent(turn(), "remember", "")).toBe("");
    db.koalaJohnnyWrote.mockResolvedValue(false);
    expect(await koalaJohnnyTaughtContent(turn(), "remember", "Altro.")).toBe("Altro.");
  });
});
