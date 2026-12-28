import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AppTriggerRegistry, AppTriggerService } from "@secondfire/adapters";
import type { PrismaClient } from "@secondfire/db";
import { createLogger, createTestSink, getLogger, installLogger } from "@secondfire/logging";
import { requestLogging } from "@secondfire/logging/hono";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { handleHttpError } from "../rpc-errors.js";
import { mountAppTriggerWebhookRoutes } from "./trigger-webhook.js";

let dir: string;
const previousLogger = getLogger();

afterEach(() => {
  installLogger(previousLogger);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

const outage = it.each([
  ["gmail", "gmail", "message.received"],
  ["composio", "googlecalendar", "GOOGLECALENDAR_EVENT_STARTING_SOON_TRIGGER"],
  ["pipedream", "google_drive", "google_drive-new-files-instant"],
]);
outage("answers 503 so %s can retry", async (provider, appId, event) => {
  dir = mkdtempSync(path.join(tmpdir(), "secondfire-mail-screen-outage-"));
  const credentials = path.join(dir, "credentials.json");
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  writeFileSync(
    credentials,
    JSON.stringify({
      type: "service_account",
      client_email: "screen@demo-project.iam.gserviceaccount.com",
      private_key_id: "key-1",
      private_key: privateKey,
      token_uri: "https://oauth2.googleapis.com/token",
    }),
    { mode: 0o600 },
  );
  vi.stubEnv(
    "SECONDFIRE_GMAIL_MODEL_ARMOR_TEMPLATE",
    "projects/demo-project/locations/europe-west4/templates/gmail-filter",
  );
  vi.stubEnv("SECONDFIRE_GMAIL_MODEL_ARMOR_CREDENTIALS_FILE", credentials);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
  const sink = createTestSink();
  installLogger(createLogger({ service: "rakazo-api", sinks: [sink] }));

  const registry = new AppTriggerRegistry().register({
    describe: () => ({ id: provider }),
    verifyAndParseWebhook: async () => ({
      kind: "events",
      events: [
        {
          provider,
          app: appId,
          event,
          accountId: "account",
          spaceId: "space",
          userId: "user",
          idempotencyKey: `${provider}:1`,
          occurredAt: new Date(0).toISOString(),
          summaryText: "Invented subject",
          fields: {},
          payload: {},
        },
      ],
      cursorUpdates: [{ accountId: "account", cursor: "2" }],
    }),
  } as unknown as Parameters<AppTriggerRegistry["register"]>[0]);
  const reads = vi.fn().mockResolvedValue([]);
  const prisma = {
    routine: { findMany: reads },
    externalTrigger: { findMany: reads },
  } as unknown as PrismaClient;
  const app = new Hono();
  app.onError(handleHttpError);
  app.use("*", requestLogging());
  mountAppTriggerWebhookRoutes(app, {
    prisma,
    appTriggers: new AppTriggerService(prisma, registry, {
      encryptionKey: "test-only-encryption-key-for-app-triggers",
      apiOrigin: "https://api.example.test",
    }),
  } as unknown as Parameters<typeof mountAppTriggerWebhookRoutes>[1]);

  const response = await app.request(`/api/v1/triggers/webhook/${provider}`, {
    method: "POST",
    body: "{}",
  });

  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({
    code: "SERVICE_UNAVAILABLE",
    error: "Gmail safety check failed. The content was withheld. Try again later.",
  });
  // Neither a routine nor the mailbox position is touched, so the next delivery starts over.
  expect(reads).not.toHaveBeenCalled();
  expect(sink.events.filter((event) => event.level === "error")).toEqual([]);
  expect(sink.events.some((row) => row.message === "secondfire.gmail_screen.event_deferred")).toBe(
    true,
  );
  expect(JSON.stringify(sink.events)).not.toContain("Invented subject");
});
