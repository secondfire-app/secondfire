import type { AdapterContext, MessagingSurface } from "@secondfire/adapter-kit";
import { APPROVAL_EXPIRED_RESULT } from "@secondfire/db";
import { describe, expect, it } from "vitest";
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

function store(rows: Array<{ file: typeof chart; bytes: Uint8Array | null; storageKey: string }>) {
  return {
    prisma: {
      artifact: {
        findFirst: async ({ where }: { where: { id: string; spaceId: string } }) => {
          const row = rows.find((item) => item.file.id === where.id);
          if (!row || where.spaceId !== "space-1") return null;
          return {
            name: row.file.name,
            mimeType: row.file.type,
            size: row.file.size,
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
      { spaceId: "space-1", files: [], context },
    );
    expect(ready).toEqual({ ok: true, ready: [] });
  });

  it("reads every file before any of them can be sent, and stops when one differs", async () => {
    const deps = store([
      { file: chart, bytes: png, storageKey: "key-1" },
      { file: notes, bytes: text, storageKey: "key-2" },
    ]);
    const ready = await readApprovedBusinessFiles(deps as never, {
      spaceId: "space-1",
      files: [chart, notes],
      context,
    });
    expect(ready).toEqual({
      ok: true,
      ready: [
        { file: chart, data: png },
        { file: notes, data: text },
      ],
    });

    const wrong = await readApprovedBusinessFiles(deps as never, {
      spaceId: "space-1",
      files: [chart, { ...notes, size: 9 }],
      context,
    });
    expect(wrong).toEqual({
      ok: false,
      error: "That file is no longer the one that was confirmed.",
    });
  });
});

describe("sendApprovedBusinessFiles", () => {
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
