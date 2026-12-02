import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { expect, it, vi } from "vitest";
import type * as ComputerLifecycleModule from "./computers/computer-lifecycle.js";
import { createRunExecutor, testCompanyModelRow } from "./koala-access-executor.test-support.js";
import { withModelRoles } from "./models/model-roles.test-support.js";
import { serializeModelSecret } from "./models/model-secret.js";

vi.mock("./computers/computer-lifecycle.js", async (importOriginal) => ({
  ...(await importOriginal<typeof ComputerLifecycleModule>()),
  acquireComputerExecutionLease: async () => null,
  acquireDedicatedScreenLeaseFence: async (
    _prisma: unknown,
    input: { computerId: string; botId: string; runId: string },
  ) => ({ ...input, fence: 7 }),
  provisionComputer: async () => ({ id: "computer-1", kind: "desktop" }),
  renewComputerExecutionLease: async () => true,
}));

const USER_ID = "user-1";
const PRIMARY = { provider: "openrouter", modelId: "openai/gpt-4o" };
const BACKUP = { provider: "openrouter", modelId: "openai/gpt-4o-mini" };
const stamp = new Date("2026-08-30T00:00:00.000Z");

type Credential = {
  id: string;
  userId: string;
  provider: string;
  label: string;
  secretId: string;
  supportsImages: boolean;
  userPreferences: [];
  createdAt: Date;
  updatedAt: Date;
};
type ProviderFilter = string | { in: string[] };

const matchesProvider = (filter: ProviderFilter | undefined, provider: string) =>
  filter === undefined ||
  (typeof filter === "string" ? filter === provider : filter.in.includes(provider));

function connection(provider: string, secretId: string): Credential {
  return {
    id: `credential-${provider}`,
    userId: USER_ID,
    provider,
    label: provider,
    secretId,
    supportsImages: false,
    userPreferences: [],
    createdAt: stamp,
    updatedAt: stamp,
  };
}

const plaintexts: Record<string, string> = {
  "secret-primary": serializeModelSecret({ kind: "api_key", key: "fake-company-key" }),
  "secret-backup": serializeModelSecret({ kind: "api_key", key: "fake-backup-key" }),
};

/**
 * Runs one unpinned turn with a personal choice different from the account main model.
 * `primaryConnected` keeps PRIMARY's connection; `backupConnected` keeps BACKUP's.
 */
async function runTurn({
  primaryConnected,
  backupConnected = true,
}: {
  primaryConnected: boolean;
  backupConnected?: boolean;
}) {
  const run: Record<string, unknown> = {
    id: "run-1",
    botId: "bot-1",
    threadId: "thread-1",
    taskId: "task-1",
    spaceId: "space-1",
    userId: USER_ID,
    status: "queued",
    trigger: "user",
    leaseFence: 0,
  };
  let preference: Record<string, unknown> | null = {
    id: "personal",
    userId: USER_ID,
    spaceId: "space-1",
    botId: "bot-1",
    ...PRIMARY,
    credentialId: "organization:primary",
    thinkingLevel: null,
    modelName: "GPT-4o",
    unavailableModel: null,
    noticeId: null,
  };
  const state = {
    credentials: [
      ...(primaryConnected ? [connection(PRIMARY.provider, "secret-primary")] : []),
      ...(backupConnected ? [connection(BACKUP.provider, "secret-backup")] : []),
    ],
    secrets: ["secret-primary", "secret-backup"].map((id) => ({
      id,
      userId: USER_ID,
      spaceId: null,
      kind: "model",
      ciphertext: `cipher-${id}`,
    })),
  };
  const credentialsFor = (where: { userId?: string; provider?: ProviderFilter }) =>
    state.credentials.filter(
      (row) => row.userId === where.userId && matchesProvider(where.provider, row.provider),
    );
  const tx = {
    userModelCredential: {
      findFirst: vi.fn(
        async (args: { where: { id: string } }) =>
          state.credentials.find((row) => row.id === args.where.id) ?? null,
      ),
      delete: vi.fn(async (args: { where: { id: string } }) => {
        const index = state.credentials.findIndex((row) => row.id === args.where.id);
        return index < 0 ? null : state.credentials.splice(index, 1)[0];
      }),
      count: vi.fn(async () => 0),
    },
    userVoiceCredential: { count: vi.fn(async () => 0) },
    $executeRaw: vi.fn(async () => 0),
    secret: {
      findFirst: vi.fn(
        async (args: { where: { id: string } }) =>
          state.secrets.find((row) => row.id === args.where.id) ?? null,
      ),
      findUnique: vi.fn(
        async (args: { where: { id: string } }) =>
          state.secrets.find((row) => row.id === args.where.id) ?? null,
      ),
      deleteMany: vi.fn(async (args: { where: { id: string } }) => {
        state.secrets = state.secrets.filter((row) => row.id !== args.where.id);
        return { count: 1 };
      }),
      update: vi.fn(async () => null),
    },
  };
  let request: AgentRunRequest | undefined;
  const runtimeRun = vi.fn(async function* (next: AgentRunRequest) {
    request = next;
    preference = null; // The person resets the choice while the selected model is working.
    yield { type: "done" as const, text: "Done" };
  });
  const memberships = [
    ...(primaryConnected
      ? [
          testCompanyModelRow(
            { userId: USER_ID, spaceId: "space-1" },
            PRIMARY,
            { id: "secret-primary", ciphertext: "cipher-secret-primary" },
            "primary",
          ),
        ]
      : []),
    ...(backupConnected
      ? [
          testCompanyModelRow(
            { userId: USER_ID, spaceId: "space-1" },
            BACKUP,
            { id: "secret-backup", ciphertext: "cipher-secret-backup" },
            "backup",
          ),
        ]
      : []),
  ];
  const companyModels = {
    findFirst: vi.fn(
      async (args: { where: Record<string, unknown> }) =>
        (await Promise.all(memberships.map((table) => table.findFirst(args)))).find(Boolean) ??
        null,
    ),
    findMany: vi.fn(async (args: { where: Record<string, unknown> }) =>
      (await Promise.all(memberships.map((table) => table.findMany(args)))).flat(),
    ),
  };
  const prisma = withModelRoles(
    {
      $queryRaw: vi.fn(async () => []),
      $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
      organizationModelConnection: companyModels,
      chatModelPreference: { findFirst: vi.fn(async () => preference) },
      user: { findUnique: vi.fn(async () => null) },
      spaceMember: { findUnique: async () => ({ id: "member-1" }) },
      run: {
        findUnique: vi.fn(async () => run),
        findUniqueOrThrow: vi.fn(async () => run),
        findFirst: vi.fn(async () => ({
          bot: { notifyOnFinish: false },
          thread: { groupId: null },
        })),
        updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          Object.assign(run, data);
          return { count: 1 };
        }),
      },
      chatGroup: { findMany: vi.fn(async () => []) },
      bot: {
        findUniqueOrThrow: vi.fn(async () => ({
          id: "bot-1",
          name: "Assistant",
          title: "Assistant",
          description: "Test assistant",
          modelProvider: null,
          modelId: null,
          thinkingLevel: null,
          computerId: "computer-1",
          computerSwitching: false,
          memoryScope: null,
          computer: { id: "computer-1", scope: "dedicated" },
        })),
        findMany: vi.fn(async () => []),
      },
      attempt: {
        findMany: vi.fn(async () => []),
        create: vi.fn(async () => ({ id: "attempt-1" })),
        update: vi.fn(),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      thread: {
        findUniqueOrThrow: vi.fn(async () => ({
          id: "thread-1",
          groupId: null,
          historyCompactionSummary: null,
          historyCompactedUpToSeq: null,
          nextMessageSeq: 2,
        })),
      },
      message: {
        findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => null),
        findFirst: vi.fn(async () => null),
      },
      task: { findUniqueOrThrow: vi.fn(async () => ({ id: "task-1", prompt: "hello" })) },
      computer: { updateMany: vi.fn(async () => ({ count: 1 })) },
      connection: { findMany: vi.fn(async () => []) },
      userModelPreference: {
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(async () => null),
      },
      userModelCredential: {
        findMany: vi.fn(
          async ({ where }: { where: { userId?: string; provider?: ProviderFilter } }) =>
            credentialsFor(where),
        ),
        findFirst: vi.fn(
          async ({ where }: { where: { id: string; userId: string } }) =>
            state.credentials.find((row) => row.id === where.id && row.userId === where.userId) ??
            null,
        ),
      },
      secret: {
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(
          async (args: { where: { id: string } }) =>
            state.secrets.find((row) => row.id === args.where.id) ?? null,
        ),
      },
      deploymentSettings: { findUnique: vi.fn(async () => null) },
      taughtSkill: { findMany: vi.fn(async () => []) },
      vaultCredential: { findMany: vi.fn(async () => []) },
      agentSkill: { findMany: vi.fn(async () => []) },
      scratchpadItem: { findMany: vi.fn(async () => []), count: vi.fn(async () => 0) },
      externalEffect: { findMany: vi.fn(async () => []) },
      userActionApprovalRule: { findMany: vi.fn(async () => []) },
      userActionAutoReviewPreference: { findUnique: vi.fn(async () => null) },
      artifact: { findMany: vi.fn(async () => []) },
    },
    [
      {
        userId: USER_ID,
        role: "main",
        position: 0,
        thinkingLevel: null,
        organizationConnectionId: "backup",
        ...BACKUP,
      },
    ],
  );
  // The run's lease runs in a transaction too.
  Object.assign(tx, {
    $queryRaw: vi.fn(async () => []),
    space: { findUnique: vi.fn(async () => null) },
    run: prisma.run,
  });
  const finalizeRun = vi.fn(async () => ({ continuationRunId: null }));
  const load = vi.fn(async (_ciphertext: string, secretId: string) => plaintexts[secretId]);
  const executor = createRunExecutor({
    prisma,
    billingEnabled: false,
    secretStore: {
      load,
      put: vi.fn(async () => ({ ciphertext: "sealed-marker" })),
      delete: vi.fn(async () => undefined),
    },
    runtime: { describe: () => ({ capabilities: { scripted: false } }), run: runtimeRun },
    sandbox: {
      describe: () => ({ capabilities: { graphical: false } }),
      listFiles: vi.fn(async () => []),
      readFile: vi.fn().mockRejectedValue(new Error("missing")),
      exportWorkspace: vi.fn(async function* () {
        yield* [];
      }),
    },
    home: { commit: vi.fn(async () => "fixture-revision") },
    memory: { read: async () => ({ documents: [] }) },
    memoryProviders: { resolve: async () => null },
    events: { append: vi.fn(async () => undefined), finalizeRun },
    jobs: { enqueue: vi.fn(async () => undefined) },
    secrets: [],
  } as unknown as Parameters<typeof createRunExecutor>[0]);
  await executor.continueRun("run-1", "worker-1");
  return { request, run, runtimeRun, finalizeRun, load, prisma, preference };
}

it("finishes with the selected model when its preference is deleted mid-run, keeping secret reads on the original executor path", async () => {
  const result = await runTurn({ primaryConnected: true, backupConnected: false });
  expect(result.runtimeRun).toHaveBeenCalledOnce();
  expect(result.preference).toBeNull();
  expect(result.request?.model).toMatchObject({
    provider: PRIMARY.provider,
    id: PRIMARY.modelId,
    apiKey: "fake-company-key",
  });
  expect(result.finalizeRun).toHaveBeenCalledWith(
    expect.objectContaining({ outcome: "completed" }),
  );
  expect(result.prisma.chatModelPreference.findFirst).toHaveBeenCalledOnce();
  expect(result.prisma.userModelCredential.findFirst).not.toHaveBeenCalled();
  expect(result.prisma.organizationModelConnection.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        id: "primary",
        grantedModels: { some: { modelId: PRIMARY.modelId } },
      }),
    }),
  );
  expect(result.load).toHaveBeenCalled();
});
