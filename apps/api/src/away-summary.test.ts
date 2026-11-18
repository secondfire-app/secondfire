import type { PrismaClient } from "@rakazo/db";
import { currentDbContext, runAsTenant } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import type { AwayRun } from "./away-summary.js";
import { buildAwaySummaryRow, getAwaySummary } from "./koala-access-away.test-support.js";

const candidate = {
  id: "run",
  hasMore: false,
  status: "completed",
  eventAt: new Date("2026-11-15T11:00:00Z"),
  messageId: "reply",
};
const run = (overrides: Partial<AwayRun> = {}): AwayRun => ({
  id: "run",
  userId: "alice",
  spaceId: "one",
  botId: "agent",
  threadId: "chat",
  status: "completed",
  trigger: "routine",
  error: null,
  bot: { name: "Legale", color: "#2A92FE", koalaAppearance: { ears: "punta", nose: "rombo" } },
  task: { prompt: "Richiesta\n  inventata" },
  routine: { name: "Controllo contratti" },
  sourceMessage: null,
  thread: { groupId: null, group: null },
  externalMessage: null,
  ...overrides,
});
const reply = {
  id: "reply",
  blocks: [{ kind: "text", text: "Ho controllato\n il contratto: [redacted]." }],
};
it("returns real one-line text, agent appearance and an exact message target", () => {
  expect(buildAwaySummaryRow(run(), candidate, reply)).toMatchObject({
    runId: "run",
    botId: "agent",
    botName: "Legale",
    color: "#2A92FE",
    // Saved in the old format, read as today's shapes.
    koalaAppearance: { ears: "piegate", nose: "classico", fur: "chiaro" },
    task: { kind: "request", text: "Controllo contratti" },
    preview: "Ho controllato il contratto: [redacted].",
    group: "done",
    threadId: "chat",
    messageId: "reply",
  });
});
it("shows the pending question rather than earlier text or secret answers", () => {
  expect(
    buildAwaySummaryRow(run({ status: "waiting_input" }), candidate, {
      id: "reply",
      blocks: [
        { kind: "text", text: "Prima" },
        {
          kind: "ask",
          text: "Posso procedere?",
          status: "pending",
          input: "secret",
          answer: "never echo this",
        },
      ],
    }),
  ).toMatchObject({ group: "waiting", preview: "Posso procedere?" });
});
// Koala: what waits for the person's answer is listed whoever started the run; the work they
// started and saw finish or fail stays out, as before.
it("lists a question waiting for the person even in a run they started, not their finished work", () => {
  expect(
    buildAwaySummaryRow(
      run({
        status: "waiting_input",
        trigger: "user",
        routine: null,
        task: { prompt: "Controlla il listino" },
      }),
      { ...candidate, status: "waiting_input" },
      {
        id: "reply",
        blocks: [{ kind: "ask", text: "Posso aprire example.test?", status: "pending" }],
      },
    ),
  ).toMatchObject({
    group: "waiting",
    preview: "Posso aprire example.test?",
    task: { kind: "request", text: "Controlla il listino" },
  });
  expect(buildAwaySummaryRow(run({ trigger: "user" }), candidate, reply)).toBeNull();
  expect(
    buildAwaySummaryRow(
      run({ status: "failed", trigger: "call_end", error: "Invented failure" }),
      { ...candidate, status: "failed" },
      reply,
    ),
  ).toBeNull();
});
it("does not show an already answered question", () => {
  expect(
    buildAwaySummaryRow(run({ status: "waiting_input" }), candidate, {
      id: "reply",
      blocks: [{ kind: "ask", text: "Già risposto", status: "answered" }],
    }),
  ).toBeNull();
});
it("uses the displayable failure reason and strips server paths", () => {
  expect(
    buildAwaySummaryRow(
      run({
        status: "failed",
        error: "Errore in /srv/private/server.ts:42:9\n    at run (/srv/private/server.ts:42:9)",
      }),
      candidate,
      reply,
    ),
  ).toMatchObject({ group: "failed", preview: "Errore in [path]" });
});
it("shows structured handoffs, external senders and group context without routing envelopes", () => {
  expect(
    buildAwaySummaryRow(
      run({
        trigger: "bot_message",
        routine: null,
        sourceMessage: {
          botId: null,
          role: "bot",
          blocks: [
            {
              kind: "bot_message_received",
              fromBotId: "sales",
              fromBotName: "Vendite",
              text: "Verifica\n il contratto",
              intent: "request",
            },
          ],
        },
        thread: { groupId: "direction", group: { name: "Direzione" } },
      }),
      candidate,
      reply,
    ),
  ).toMatchObject({
    task: { kind: "handoff", from: "Vendite", text: "Verifica il contratto" },
    groupId: "direction",
    groupName: "Direzione",
  });
  expect(
    buildAwaySummaryRow(
      run({ trigger: "messaging", routine: null, externalMessage: { senderName: "Studio Ferri" } }),
      candidate,
      reply,
    )?.task,
  ).toEqual({ kind: "message", from: "Studio Ferri" });
});
it("caps text, preserves redactions and refuses malformed internal block data", () => {
  expect(
    buildAwaySummaryRow(run({ routine: null }), candidate, {
      id: "reply",
      blocks: [{ kind: "text", text: "x".repeat(300) }],
    })?.preview.length,
  ).toBeLessThanOrEqual(160);
  expect(
    buildAwaySummaryRow(
      run({ trigger: "bot_message", routine: null, task: { prompt: "internal private envelope" } }),
      candidate,
      reply,
    )?.task,
  ).toEqual({ kind: "handoff", from: "", text: "" });
});
it("batches content reads and scopes the hydrated runs again to the person and space", async () => {
  const findMany = vi.fn(async (_options: unknown) => [run()]);
  const messages = vi.fn(async () => [reply]);
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]),
    run: { findMany },
    message: { findMany: messages },
  } as unknown as PrismaClient;
  const result = await getAwaySummary(
    prisma,
    { userId: "alice", spaceId: "one" },
    new Date("2026-11-15T12:00:00Z"),
  );
  expect(result.rows).toHaveLength(1);
  expect(result.asOf).toBe("2026-11-15T12:00:00.000Z");
  expect(result.hasMore).toBe(false);
  expect(findMany).toHaveBeenCalledTimes(1);
  expect(findMany.mock.calls[0]?.[0]).toMatchObject({
    where: { userId: "alice", spaceId: "one", id: { in: ["run"] } },
    take: 200,
  });
  expect(messages).toHaveBeenCalledTimes(1);
});

it("labels an inbound channel message by sender, without exposing its delivery envelope", () => {
  expect(
    buildAwaySummaryRow(
      run({
        trigger: "webhook",
        routine: null,
        task: { prompt: "private delivery envelope" },
        sourceMessage: {
          botId: null,
          role: "user",
          blocks: [
            { kind: "delivery" },
            {
              kind: "channel_message",
              provider: "email",
              channelId: "inbox",
              fromAddress: "sender@example.test",
              fromLabel: "Studio Ferri",
              text: "Richiesta inventata",
            },
          ],
        },
      }),
      candidate,
      reply,
    )?.task,
  ).toEqual({ kind: "message", from: "Studio Ferri" });
});

it("drops a candidate whose outcome changed while its content was loading", async () => {
  const prisma = {
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...candidate, status: "waiting_input" }]),
    run: { findMany: vi.fn(async () => [run()]) },
    message: { findMany: vi.fn(async () => [reply]) },
  } as unknown as PrismaClient;
  expect(
    (
      await getAwaySummary(
        prisma,
        { userId: "alice", spaceId: "one" },
        new Date("2026-11-15T12:00:00Z"),
      )
    ).rows,
  ).toEqual([]);
});

it.each(["webhook", "messaging"])(
  "never displays a raw %s delivery payload as the task",
  (trigger) => {
    expect(
      buildAwaySummaryRow(
        run({
          trigger,
          routine: null,
          task: { prompt: "Inbound email: private raw body" },
          sourceMessage: {
            role: "user",
            botId: null,
            blocks: [
              { kind: "delivery" },
              { kind: "text", text: "internal raw delivery envelope" },
            ],
          },
        }),
        candidate,
        reply,
      )?.task,
    ).toEqual({ kind: "message", from: "" });
  },
);
it("labels group handoffs using their sending agent and request", () => {
  expect(
    buildAwaySummaryRow(
      run({
        trigger: "follow_up",
        sourceMessage: {
          role: "bot",
          botId: "sales",
          blocks: [
            {
              kind: "handoff",
              fromBotId: "sales",
              toBotId: "agent",
              text: "Controlla il contratto",
            },
          ],
        },
      }),
      candidate,
      reply,
      "Vendite",
    )?.task,
  ).toEqual({ kind: "handoff", from: "Vendite", text: "Controlla il contratto" });
});

it("excludes the person's own channel messages using a bounded account identity lookup", async () => {
  const actor = { userId: "alice", spaceId: "one" };
  const channelRun = (id: string, provider: string, fromAddress: string) =>
    run({
      id,
      trigger: "messaging",
      sourceMessage: {
        role: "user",
        botId: null,
        blocks: [
          {
            kind: "channel_message",
            provider,
            fromAddress,
            fromLabel: "Mittente",
            channelId: "channel",
            text: "Inventato",
          },
        ],
      },
    });
  const own = channelRun("own", "slack", "alice-address");
  const peer = channelRun("peer", "slack", "peer-address");
  const otherProvider = channelRun("other-provider", "other-app", "alice-address");
  const identities = vi.fn(async () => {
    expect(currentDbContext()?.kind).toBe("system");
    return [{ provider: "slack", address: "alice-address" }];
  });
  const prisma = {
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(
        [own, peer, otherProvider].map((run) => ({ ...candidate, id: run.id })),
      ),
    run: { findMany: vi.fn(async () => [own, peer, otherProvider]) },
    message: { findMany: vi.fn(async () => [reply]) },
    messagingIdentity: { findMany: identities },
  } as unknown as PrismaClient;
  await runAsTenant(actor, async () => {
    const result = await getAwaySummary(prisma, actor, candidate.eventAt);
    expect(result.rows.map((row) => row.runId)).toEqual(["peer", "other-provider"]);
    expect(currentDbContext()).toMatchObject({ kind: "tenant", ...actor });
  });
  expect(identities).toHaveBeenCalledExactlyOnceWith({
    where: {
      userId: "alice",
      OR: [
        { provider: "slack", address: "alice-address" },
        { provider: "slack", address: "peer-address" },
        { provider: "other-app", address: "alice-address" },
      ],
    },
    select: { provider: true, address: true },
    take: 200,
  });
});
it.each(["file", "image", "empty", "missing"])(
  "marks actual attachments on the server: %s",
  (kind) => {
    const blocks =
      kind === "empty"
        ? []
        : [
            {
              kind,
              artifactId: "invented",
              name: "inventato.png",
              mimeType: "image/png",
              size: 10,
            },
          ];
    expect(
      buildAwaySummaryRow(
        run(),
        candidate,
        kind === "missing" ? undefined : { id: "reply", blocks },
      )?.hasAttachment,
    ).toBe(kind === "file" || kind === "image");
  },
);
