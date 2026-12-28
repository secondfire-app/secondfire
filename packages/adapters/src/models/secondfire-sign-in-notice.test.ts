import type { PrismaClient } from "@secondfire/db";
import { expect, it, vi } from "vitest";
import { serializeModelSecret } from "./model-secret.js";
import { notifyExpiringModelSignIns } from "./model-sign-in-expiry-notice.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 22, 12);

it("warns in Italian that a model sign-in ends", async () => {
  const alerts: string[] = [];
  const candidate = {
    id: "credential",
    userId: "ada",
    provider: "anthropic",
    secretId: "secret",
    ciphertext: serializeModelSecret({
      kind: "oauth",
      credential: { type: "oauth", access: "fake", refresh: "fake", expires: now + DAY_MS },
    }),
    createdAt: new Date(now - 25 * DAY_MS),
  };
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValueOnce([candidate]).mockResolvedValue([]),
    routine: { findFirst: async () => null },
    run: { findFirst: async () => ({ spaceId: "space", botId: "bot", threadId: "thread" }) },
    user: { findUnique: async () => ({ locale: "it-IT" }) },
    userModelCredential: { updateMany: async () => ({ count: 1 }) },
  } as unknown as PrismaClient;

  await notifyExpiringModelSignIns({
    prisma,
    secretStore: { load: async (ciphertext) => ciphertext },
    events: {
      publishChatAlert: async (_userId, alert) => {
        alerts.push(alert.title, alert.body);
      },
    },
    now: () => now,
  })();

  expect(alerts[0]).toMatch(/^Accesso a .+ in scadenza$/);
  expect(alerts[1]).toContain("scade fra 3 giorni");
});
