import type { PrismaClient } from "@secondfire/db";
import { expect, it, vi } from "vitest";
import { EncryptedSecretStore } from "../../secrets/secrets.js";
import type { WorkActivityPushProvider } from "./work-activity.js";
import { WorkActivities } from "./work-activity.js";

it("keeps protected progress out of activity starts and updates, including cached steps", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const key = "fixture-activity-key";
  const store = new EncryptedSecretStore(key);
  const context = {
    userId: "user",
    spaceId: "space",
    operationId: "fixture",
    traceId: "fixture",
    signal: new AbortController().signal,
  };
  const card = await store.put("update-token", context, { recordId: "work-activity:card" });
  const phone = await store.put("start-token", context, { recordId: "work-activity-start:phone" });
  const restricted = new Set(["marked"]);
  const createdAt = new Date(Date.now() - 60_000);
  const prisma = {
    $queryRaw: async (_query: TemplateStringsArray, ids: string[]) =>
      ids.filter((id) => restricted.has(id)).map((id) => ({ id })),
    user: { findUnique: async () => ({ locale: "it-IT" }) },
    session: { findMany: async () => [{ id: "card-session" }, { id: "phone-session" }] },
    workActivityToken: {
      findMany: async () => [
        { tokenDigest: "card", sessionId: "card-session", ciphertext: card.ciphertext },
      ],
      updateMany: async () => ({ count: 1 }),
    },
    workActivityStartToken: {
      findMany: async () => [
        {
          tokenDigest: "phone",
          sessionId: "phone-session",
          ciphertext: phone.ciphertext,
          startedAt: null,
        },
      ],
      updateMany: async () => ({ count: 1 }),
    },
    run: {
      findMany: async () =>
        ["marked", "ordinary"].map((id) => ({
          id,
          threadId: id,
          botId: id,
          status: "running",
          trigger: "message",
          createdAt,
          spaceId: context.spaceId,
          thread: { groupId: null },
          bot: { name: id },
        })),
    },
    event: {
      findMany: async ({ where }: { where: { runId: string; seq: { gt?: number } } }) =>
        where.seq.gt
          ? []
          : [{ seq: 1, payload: { activity: true, text: `Checking ${where.runId} report` } }],
    },
  } as unknown as PrismaClient;
  const send = vi.fn<WorkActivityPushProvider["send"]>().mockResolvedValue("sent");
  const start = vi.fn<WorkActivityPushProvider["start"]>().mockResolvedValue("sent");
  const activity = new WorkActivities(prisma, key, { send, start });

  await activity.sync(context.userId);
  for (const push of [send, start]) {
    const rows = push.mock.lastCall?.[1].state.rows;
    expect(rows?.map(({ line }) => line)).toEqual(["Al lavoro", "Checking ordinary report"]);
    expect(rows?.[0]).not.toHaveProperty("threadId");
  }

  restricted.add("ordinary");
  await activity.sync(context.userId);
  expect(send.mock.lastCall?.[1].state.rows.map(({ line }) => line)).toEqual([
    "Al lavoro",
    "Al lavoro",
  ]);
});
