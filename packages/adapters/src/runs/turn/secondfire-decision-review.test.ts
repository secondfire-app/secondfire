import { installAuditEventStore } from "@secondfire/db";
import { afterEach, expect, it, vi } from "vitest";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { autoReviewCheckerProvider } from "./run-auto-review.js";

afterEach(() => {
  installAuditEventStore(undefined);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(["opencode-go", "opencode"])(
  "checks Koala policy before sending a %s review",
  async (provider) => {
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "local,opencode-go,opencode");
    const fetchReview = vi.fn(async () =>
      Response.json({
        answers: { decision: { type: "choice", choice: "pass", confidence: 0.99 } },
      }),
    );
    vi.stubGlobal("fetch", fetchReview);
    let personalModelsEnabled = false;
    let blocked = false;
    const createAudit = vi.fn();
    installAuditEventStore({
      auditEvent: { createMany: createAudit },
      space: { findUnique: async () => ({ organizationId: "organization", name: "Test space" }) },
      user: { findUnique: async () => ({ email: "member@example.test" }) },
    } as unknown as Parameters<typeof installAuditEventStore>[0]);
    const charge = {
      usageRecord: { createMany: vi.fn() },
      modelCreditEntry: { findUnique: async () => null },
    };
    const deps = {
      billingEnabled: false,
      secretStore: { load: async () => "fake-api-key" },
      prisma: {
        userModelCredential: {
          findFirst: async () => ({
            id: "connection",
            provider,
            secretId: "secret",
            userPreferences: [],
          }),
        },
        secret: { findFirst: async () => ({ id: "secret", ciphertext: "fake-sealed-key" }) },
        message: { findMany: async () => [] },
        $queryRaw: async (sql: TemplateStringsArray) => {
          const query = sql.join("");
          if (query.includes("secondfire_personal_models_disabled"))
            return [
              { organizationId: "organization", role: "member", enabled: personalModelsEnabled },
            ];
          if (query.includes("secondfire_document_levels")) return [];
          if (query.includes("secondfire_model_level_blocks")) return [{ blocked }];
          throw new Error("Unexpected database query");
        },
        $transaction: async (work: (tx: typeof charge) => unknown) => work(charge),
      },
    } as unknown as ExecutorDeps;
    const scope = {
      runId: "run",
      spaceId: "space",
      userId: "member",
      botId: "bot",
      threadId: "thread",
      operationId: "auto-review:run",
    };
    const checker = await autoReviewCheckerProvider(
      deps,
      scope,
      { memberChecker: true, registerSecrets: () => undefined },
      { provider, model: "jev-1.14", credentialId: "connection" },
    );
    const review = () =>
      checker.review(
        {
          toolName: "fixture_action",
          connectorKind: "fixture",
          args: {},
          userTask: "Review this action",
          botDescription: "Test bot",
          matchingRules: [],
        },
        { ...scope, traceId: "review", signal: new AbortController().signal },
      );

    await expect(review()).resolves.toMatchObject({ decision: "error" });
    expect(fetchReview).not.toHaveBeenCalled();

    personalModelsEnabled = true;
    blocked = true;
    await expect(review()).resolves.toMatchObject({ decision: "error" });
    expect(fetchReview).not.toHaveBeenCalled();
    expect(createAudit).toHaveBeenLastCalledWith({
      data: [
        expect.objectContaining({
          action: "secondfire.model_call",
          outcome: "denied",
          runId: "run",
        }),
      ],
    });

    blocked = false;
    await expect(review()).resolves.toMatchObject({ decision: "pass" });
    expect(fetchReview).toHaveBeenCalledOnce();
    expect(createAudit).toHaveBeenLastCalledWith({
      data: [
        expect.objectContaining({
          action: "secondfire.model_call",
          outcome: "success",
          runId: "run",
          threadId: "thread",
          metadata: expect.objectContaining({ payer: "api_key", provider, status: 200 }),
        }),
      ],
    });
  },
);
