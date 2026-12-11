import { afterEach, expect, it, vi } from "vitest";
import { registeredDeploymentMessagingCodecs } from "../messaging/deployment-messaging-settings.js";
import { messagingEnvFromProcess } from "../messaging/messaging-platforms.js";
import { configuredMessaging } from "./server-foundation.js";

afterEach(() => vi.unstubAllEnvs());

it.each([true, false])(
  "honors the messaging switch in Koala with inbound polling set to %s",
  (pollInboundMessages) => {
    const config = {
      prisma: {} as Parameters<typeof configuredMessaging>[0]["prisma"],
      secrets: {} as Parameters<typeof configuredMessaging>[0]["secrets"],
      jobs: {} as Parameters<typeof configuredMessaging>[0]["jobs"],
      env: {
        ...messagingEnvFromProcess({
          API_URL: "https://api.example.test",
          LINQ_API_KEY: "fake-api-key",
          LINQ_SIGNING_SECRET: "fake-signing-secret",
          LINQ_PHONE_NUMBER: "+12025550123",
          SLACK_SIGNING_SECRET: "fake-slack-signing-secret",
        }),
        slackClientId: "fake-client-id",
        slackClientSecret: "fake-client-secret",
      },
      deploymentModelConfigured: true,
      openSignup: false,
      pollInboundMessages,
      deploymentCodecs: registeredDeploymentMessagingCodecs(),
    };

    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("MESSAGING_ENABLED", "true");
    const enabled = configuredMessaging(config);
    expect(enabled.messaging).toBeDefined();
    expect(enabled.installations).toBeDefined();

    vi.stubEnv("MESSAGING_ENABLED", "false");
    expect(configuredMessaging(config)).toEqual({
      messaging: undefined,
      installations: undefined,
    });
  },
);
