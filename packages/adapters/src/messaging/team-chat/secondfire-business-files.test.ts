import type { AdapterContext, MessagingSurface } from "@secondfire/adapter-kit";
import { sha256Hex } from "@secondfire/core/node/opaque-token";
import { APPROVAL_EXPIRED_RESULT } from "@secondfire/db";
import { describe, expect, it, vi } from "vitest";
import {
  DENIED_ACTION_ERROR,
  resolveDuplicateEffectGate,
} from "../../approvals/approval-effect.js";
import {
  businessQueueHoldsFile,
  readApprovedBusinessFiles,
  sendApprovedBusinessFiles,
} from "./secondfire-business-files.js";

const context = {
  operationId: "op",
  traceId: "tr",
  spaceId: "space-1",
  userId: "user-1",
  signal: new AbortController().signal,
} as AdapterContext;

const chart = { id: "art-1", name: "chart.png", type: "image/png", size: 4 };
const notes = { id: "art-2", name: "notes.txt", type: "text/plain", size: 2 };
const png = new Uint8Array([1, 2, 3, 4]);
const text = new Uint8Array([9, 8]);
const source = {
  spaceId: "space-1",
  threadId: "telegram:biz:conn-1:222",
  sourceMessageId: "msg-1",
};
const approvedRequest = {
  files: [chart, notes],
  businessFileApproval: { threadId: source.threadId, hashes: [sha256Hex(png), sha256Hex(text)] },
};

function store(rows: Array<{ file: typeof chart; bytes: Uint8Array; storageKey: string }>) {
  return {
    prisma: {
      $queryRaw: vi.fn(
        async (_query: TemplateStringsArray, ..._values: unknown[]): Promise<unknown[]> => [],
      ),
      artifact: {
        findFirst: async ({ where }: { where: { id: string; spaceId: string } }) => {
          const row = rows.find((item) => item.file.id === where.id);
          if (!row || where.spaceId !== "space-1") return null;
          return {
            name: row.file.name,
            mimeType: row.file.type,
            size: row.file.size,
            hash: sha256Hex(row.bytes),
            storageKey: row.storageKey,
            userId: "user-1",
          };
        },
      },
    },
    artifacts: {
      get: async (storageKey: string) =>
        rows.find((item) => item.storageKey === storageKey)?.bytes ?? null,
    },
  };
}

describe("readApprovedBusinessFiles", () => {
  it("reads nothing when the reply has no files", async () => {
    const ready = await readApprovedBusinessFiles(
      { prisma: {} as never },
      { ...source, files: [], context, approvedRequest: undefined },
    );
    expect(ready).toEqual({ ok: true, ready: [] });
  });

  it("reads every file before any of them can be sent, and stops when one differs", async () => {
    const deps = store([
      { file: chart, bytes: png, storageKey: "key-1" },
      { file: notes, bytes: text, storageKey: "key-2" },
    ]);
    const ready = await readApprovedBusinessFiles(deps as never, {
      ...source,
      files: [chart, notes],
      context,
      approvedRequest,
    });
    expect(ready).toEqual({
      ok: true,
      ready: [
        { file: chart, data: png },
        { file: notes, data: text },
      ],
    });

    const wrong = await readApprovedBusinessFiles(deps as never, {
      ...source,
      files: [chart, { ...notes, size: 9 }],
      context,
      approvedRequest,
    });
    expect(wrong).toEqual({
      ok: false,
      error: "That file is no longer the one that was confirmed.",
    });
  });

  it("rejects bytes that changed without a change in size or metadata", async () => {
    const deps = store([
      { file: chart, bytes: png, storageKey: "key-1" },
      { file: notes, bytes: text, storageKey: "key-2" },
    ]);
    const get = deps.artifacts.get;
    deps.artifacts.get = (key) =>
      key === "key-1" ? Promise.resolve(Uint8Array.of(4, 3, 2, 1)) : get(key);
    await expect(
      readApprovedBusinessFiles(deps as never, {
        ...source,
        files: [chart, notes],
        approvedRequest,
        context,
      }),
    ).resolves.toMatchObject({ ok: false });
  });

  it("refuses an approved file whose origin is now reserved", async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    try {
      const deps = store([
        { file: chart, bytes: png, storageKey: "key-1" },
        { file: notes, bytes: text, storageKey: "key-2" },
      ]);
      deps.prisma.$queryRaw.mockImplementation(async (query, ...values) =>
        query.join("?").includes("AS restricted")
          ? [{ restricted: false }]
          : [{ hit: values[0] === notes.id }],
      );
      await expect(
        readApprovedBusinessFiles(deps as never, {
          ...source,
          files: [chart, notes],
          approvedRequest,
          context,
        }),
      ).resolves.toEqual({ ok: false, error: "Un documento riservato resta nell’azienda." });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("sendApprovedBusinessFiles", () => {
  it("rechecks the next file when its level changed during the reply", async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    try {
      const sent: string[] = [];
      const surface = {
        sendToThread: async ({ attachment }: { attachment: { name: string } }) => {
          sent.push(attachment.name);
          return { handle: "posted" };
        },
      } as unknown as MessagingSurface;
      const prisma = {
        $queryRaw: async (query: TemplateStringsArray, artifactId: unknown) =>
          query.join("?").includes("AS restricted")
            ? [{ restricted: false }]
            : [{ hit: artifactId === notes.id && sent.length > 0 }],
        messagingOutbound: {
          findMany: async () => [],
          upsert: async () => ({ id: "out-1" }),
        },
      };
      const result = await sendApprovedBusinessFiles({
        prisma: prisma as never,
        surface,
        context,
        signal: context.signal,
        threadId: source.threadId,
        botName: "Assistant",
        sourceMessageId: source.sourceMessageId,
        key: "business-reply:1",
        ready: [
          { file: chart, data: png },
          { file: notes, data: text },
        ],
      });
      expect(result).toMatchObject({ ok: false, first: { id: "out-1" } });
      expect(sent).toEqual([chart.name]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("sends each confirmed file once and does not continue after a failure", async () => {
    const sent: string[] = [];
    const rows: Array<{ idempotencyKey: string; id: string }> = [];
    const surface = {
      sendToThread: async (request: { attachment?: { name: string } }) => {
        sent.push(request.attachment?.name ?? "");
        if (sent.length === 2) throw new Error("provider unavailable");
        return { handle: `h-${sent.length}` };
      },
    } as unknown as MessagingSurface;
    const prisma = {
      messagingOutbound: {
        findMany: async () => rows,
        upsert: async ({
          where,
          create,
        }: {
          where: { idempotencyKey: string };
          create: unknown;
        }) => {
          const row = { id: `out-${rows.length + 1}`, ...((create as object) ?? {}), ...where };
          rows.push({ idempotencyKey: where.idempotencyKey, id: row.id });
          return { id: row.id };
        },
      },
    };
    const first = await sendApprovedBusinessFiles({
      prisma: prisma as never,
      surface,
      context,
      signal: new AbortController().signal,
      threadId: "telegram:biz:conn-1:222",
      botName: "Assistant",
      sourceMessageId: "msg-1",
      key: "business-reply:1",
      ready: [
        { file: chart, data: png },
        { file: notes, data: text },
      ],
    });
    expect(first.ok).toBe(false);
    expect(sent).toEqual(["chart.png", "notes.txt"]);
    expect(rows.map((row) => row.idempotencyKey)).toEqual(["business-reply:1#file:art-1"]);

    sent.length = 0;
    const again = await sendApprovedBusinessFiles({
      prisma: prisma as never,
      surface,
      context,
      signal: new AbortController().signal,
      threadId: "telegram:biz:conn-1:222",
      botName: "Assistant",
      sourceMessageId: "msg-1",
      key: "business-reply:1",
      ready: [{ file: chart, data: png }],
    });
    expect(again).toMatchObject({ ok: true });
    expect(sent).toEqual([]);
  });
});

describe("businessQueueHoldsFile", () => {
  it("holds a Telegram Business thread and leaves every other thread alone", () => {
    expect(businessQueueHoldsFile("telegram:biz:conn-1:222")).toBe(true);
    expect(businessQueueHoldsFile("telegram:123")).toBe(false);
    expect(businessQueueHoldsFile("slack:C1:1700.1")).toBe(false);
  });
});

describe("a Telegram Business file yes", () => {
  it("does not run again after a no, an expiry, or a send that already finished", () => {
    expect(resolveDuplicateEffectGate({ status: "denied" }, "reply_business_chat")).toEqual({
      action: "return",
      result: { error: DENIED_ACTION_ERROR },
    });
    expect(
      resolveDuplicateEffectGate(
        { status: "denied", result: APPROVAL_EXPIRED_RESULT },
        "reply_business_chat",
      ),
    ).toEqual({ action: "return", result: APPROVAL_EXPIRED_RESULT });
    const done = { ok: true, message_id: "out-1" };
    expect(
      resolveDuplicateEffectGate({ status: "completed", result: done }, "reply_business_chat"),
    ).toEqual({ action: "return", result: done });
  });
});
