import { isDeepStrictEqual } from "node:util";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { listPiCatalog, ProviderCatalogCache, serializeModelSecret } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { organizationModelConnectionIn } from "@rakazo/db";
import { vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { handleRpcError } from "../rpc-errors.js";

export const owner: Actor = {
  userId: "user-one",
  spaceId: "space-one",
  email: "one@rakazo.test",
  isDeploymentOwner: true,
};

export function setupModelSettings(
  options: {
    actor?: Actor;
    grok?: boolean;
    credentialProvider?: string;
    grantedModelIds?: string[];
    companyConnections?: Array<{
      id: string;
      provider: string;
      modelId: string;
      granted: string[];
      ciphertext: string;
    }>;
    allowPrivateEndpoint?: boolean;
    codexCatalog?: RouterDeps["codexCatalog"];
    credits?: boolean;
    deployment?: { provider: string; model: string };
    routerFactory?: typeof createRouter;
    existing?: Array<Record<string, unknown>>;
    /** An openai-compatible connection with this stored list and own model. */
    compatible?: { enabledModelIds: string[]; defaultModel: string; baseUrl?: string };
    /** Spaces whose member keeps their own models instead of the account's. */
    overrides?: Array<{ userId: string; spaceId: string }>;
  } = {},
) {
  const userPreferences = options.compatible
    ? [{ modelId: options.compatible.defaultModel, thinkingLevel: null, updatedAt: new Date(0) }]
    : [];
  const credential = {
    id: "credential-one",
    userId: owner.userId,
    provider:
      options.credentialProvider ??
      (options.grok ? "xai" : options.compatible ? "openai-compatible" : "openrouter"),
    label: "fixture",
    secretId: "secret-one",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    userPreferences,
  };
  // `existing` describes the main model's fallbacks, positioned after its primary. A row
  // with a spaceId is that Space's own copy; one without is the account's.
  let roleRows: Array<Record<string, unknown>> = (options.existing ?? []).map((row) => ({
    ...row,
    role: "main",
    position: Number(row.position) + 1,
    thinkingLevel: null,
  }));
  const roleTable = (copy: "account" | "space") => {
    const owns = (row: Record<string, unknown>, where: Record<string, string>) =>
      (copy === "space") === (row.spaceId !== undefined) &&
      Object.entries(where).every(([key, value]) => row[key] === value);
    return {
      // This fixture owns both reads and writes for each settings scope.
      modelRoles: true as const,
      findMany: vi.fn(async ({ where }: { where: Record<string, string> }) =>
        roleRows
          .filter((row) => owns(row, where))
          .sort((left, right) => Number(left.position) - Number(right.position)),
      ),
      deleteMany: vi.fn(async ({ where }: { where: Record<string, string> }) => {
        roleRows = roleRows.filter((row) => !owns(row, where));
        return { count: 0 };
      }),
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        roleRows.push(...data);
        return { count: data.length };
      }),
    };
  };
  const userModelRoleChoice = roleTable("account");
  const spaceModelRoleChoice = roleTable("space");
  type OverrideKey = { spaceId: string; userId: string; setting: string };
  let overrides: OverrideKey[] = (options.overrides ?? []).map((row) => ({
    ...row,
    setting: "models",
  }));
  const sameOverride = (left: OverrideKey, right: OverrideKey) =>
    left.spaceId === right.spaceId &&
    left.userId === right.userId &&
    left.setting === right.setting;
  const spaceSettingOverride = {
    findUnique: vi.fn(
      async ({ where }: { where: { spaceId_userId_setting: OverrideKey } }) =>
        overrides.find((row) => sameOverride(row, where.spaceId_userId_setting)) ?? null,
    ),
    findMany: vi.fn(async ({ where }: { where: { spaceId: string; userId: string } }) =>
      overrides.filter((row) => row.spaceId === where.spaceId && row.userId === where.userId),
    ),
    create: vi.fn(async ({ data }: { data: OverrideKey }) => {
      overrides.push(data);
      return data;
    }),
    delete: vi.fn(async ({ where }: { where: { spaceId_userId_setting: OverrideKey } }) => {
      overrides = overrides.filter((row) => !sameOverride(row, where.spaceId_userId_setting));
      return where.spaceId_userId_setting;
    }),
  };
  const spaceMember = { updateMany: vi.fn(async () => ({ count: 0 })) };
  const tx = {
    userModelRoleChoice,
    spaceModelRoleChoice,
    spaceSettingOverride,
    spaceMember,
    $queryRaw: vi.fn().mockResolvedValue([{ locked: 1 }]),
  };
  const organizationId = "test-company";
  const modelIds =
    options.grantedModelIds ??
    (options.compatible
      ? options.compatible.enabledModelIds
      : options.grok
        ? listPiCatalog()
            .filter((entry) => entry.provider === "xai" && !entry.placeholder)
            .map((entry) => entry.id)
        : [
            listPiCatalog().find(
              (entry) => entry.provider === credential.provider && !entry.placeholder,
            )?.id,
          ].filter((id): id is string => Boolean(id)));
  const fixtures =
    options.companyConnections ??
    (options.credits
      ? []
      : modelIds.slice(0, 1).map((modelId) => ({
          id: "company-model-one",
          provider: credential.provider,
          modelId,
          granted: modelIds,
          ciphertext: "fixture-ciphertext",
        })));
  const companyModels = fixtures.map(({ id, provider, modelId, granted, ciphertext }) => ({
    id,
    organizationId,
    provider,
    modelId,
    ciphertext,
    grantedModels: granted.map((modelId) => ({ modelId })),
    label: credential.label,
    createdAt: new Date(0),
    secretId: id === "company-model-one" ? credential.secretId : id + "-secret",
    supportsImages: false,
  }));
  function companyRows(where: Record<string, unknown>) {
    const isCompany =
      where.organizationId === organizationId ||
      isDeepStrictEqual(where.organization, organizationModelConnectionIn(owner).organization);
    return isCompany
      ? companyModels.filter(
          (row) =>
            (!where.id || row.id === where.id) &&
            (!where.secretId || row.secretId === where.secretId) &&
            (!where.ciphertext || row.ciphertext === where.ciphertext) &&
            (!where.provider || row.provider === where.provider) &&
            (!where.modelId || row.modelId === where.modelId) &&
            (!where.grantedModels ||
              row.grantedModels.some(
                ({ modelId }) =>
                  modelId === (where.grantedModels as { some: { modelId: string } }).some.modelId,
              )),
        )
      : [];
  }
  const prisma = {
    deploymentSettings: { findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null) },
    // Saved choices that keep a model listed after new users stop being offered it.
    bot: { findMany: vi.fn(async () => []) },
    routine: { findMany: vi.fn(async () => []) },
    organizationModelConnection: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => companyRows(where)),
      findFirst: vi.fn(
        async ({ where }: { where: Record<string, unknown> }) => companyRows(where)[0] ?? null,
      ),
    },
    member: {
      findFirst: vi.fn(async ({ where }: { where: { userId: string; organizationId: string } }) =>
        where.userId === owner.userId && where.organizationId === organizationId
          ? { role: "owner" }
          : null,
      ),
    },
    spaceMember: { findUnique: vi.fn(async () => ({ organizationModelConnectionId: null })) },
    space: {
      findUnique: vi.fn(async () => ({ organizationId })),
      findFirst: vi.fn(async () => ({ organization: { modelCredits: { mode: "credits" } } })),
      findUnique: vi.fn(async () => null),
    },
    userModelRoleChoice,
    spaceModelRoleChoice,
    spaceSettingOverride,
    spaceMember,
    userModelCredential: {
      findMany: vi.fn(
        async ({ where }: { where: { userId: string; provider?: string | { in: string[] } } }) =>
          !options.credits &&
          where.userId === owner.userId &&
          (!where.provider ||
            (typeof where.provider === "string"
              ? where.provider === credential.provider
              : where.provider.in.includes(credential.provider)))
            ? [credential]
            : [],
      ),
      findFirst: vi.fn(async ({ where }: { where: { id?: string; userId: string } }) =>
        !options.credits && where.userId === owner.userId && where.id === credential.id
          ? { ...credential, userPreferences: [] }
          : null,
      ),
    },
    userModelPreference: {
      findMany: vi.fn().mockResolvedValue(userPreferences.map((row) => ({ ...row, credential }))),
      findFirst: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    secret: {
      findMany: vi.fn().mockResolvedValue([{ id: "secret-one", ciphertext: "fixture-ciphertext" }]),
      findFirst: vi.fn().mockResolvedValue({ id: "secret-one", ciphertext: "fixture-ciphertext" }),
    },
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  } as unknown as PrismaClient;
  Object.assign(tx, {
    organizationModelConnection: prisma.organizationModelConnection,
    member: prisma.member,
    space: prisma.space,
    spaceMember: prisma.spaceMember,
    secret: prisma.secret,
    userModelPreference: prisma.userModelPreference,
    userModelCredential: prisma.userModelCredential,
  });
  const deps = {
    providerCatalog: options.grok
      ? new ProviderCatalogCache({
          enabled: true,
          probe: async () =>
            listPiCatalog()
              .filter((entry) => entry.provider === "xai")
              .map((entry) => entry.id),
          fetch: async () =>
            Response.json({
              models: [{ id: listPiCatalog().find((entry) => entry.provider === "xai")!.id }],
            }),
        })
      : new ProviderCatalogCache({ enabled: false }),
    codexCatalog: options.codexCatalog ?? { read: async () => undefined },
    billing: options.credits ? { modelCreditsEnabled: true } : undefined,
    prisma,
    events: { publishSpaceChange: vi.fn(async () => undefined) },
    secrets: {
      // A fixture ciphertext that is already a stored secret decrypts to itself.
      load: vi.fn((ciphertext: string) =>
        options.grok
          ? JSON.stringify({
              kind: "oauth",
              credential: {
                type: "oauth",
                access: "invented",
                refresh: "invented-refresh",
                expires: 2_000_000_000_000,
              },
            })
          : ciphertext.startsWith("{")
            ? ciphertext
            : options.compatible
              ? serializeModelSecret({
                  kind: "openai_compatible",
                  baseUrl: options.compatible.baseUrl ?? "http://127.0.0.1:11434/v1",
                  enabledModelIds: options.compatible.enabledModelIds,
                })
              : "fake-api-key-for-offline-tests",
      ),
    },
    env: {
      agentRuntime: "pi",
      defaultProvider: options.deployment?.provider ?? "openrouter",
      defaultModel: options.deployment?.model ?? "unused-test-model",
      deploymentModelConfigured: Boolean(options.deployment),
      webOrigin: "http://127.0.0.1:5173",
      screenProxySecret: "fixture-secret",
      sandboxProvider: "fake",
      mcpAllowPrivateEndpoint: options.allowPrivateEndpoint ?? true,
    },
    dataDir: "C:/scratch/rakazo-model-backups",
  } as unknown as RouterDeps;
  const actor = options.actor ?? owner;
  const handler = new RPCHandler((options.routerFactory ?? createRouter)(deps), {
    clientInterceptors: [onError((error, { path }) => handleRpcError(error, path))],
  });
  const call = async (procedure: string, input: unknown) => {
    const { response } = await handler.handle(
      new Request(`http://127.0.0.1/rpc/${procedure}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: input }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    if (!response) throw new Error(`no response for ${procedure}`);
    return { response };
  };
  const roles = () => roleRows;
  // The main model's fallbacks in the shape `existing` takes.
  const rows = () =>
    roleRows
      .filter((row) => row.role === "main" && Number(row.position) > 0)
      .map(({ userId, spaceId, provider, modelId, position }) => ({
        userId,
        spaceId,
        provider,
        modelId,
        position: Number(position) - 1,
      }));
  return {
    rows,
    roles,
    prisma,
    deps,
    secrets: deps.secrets,
    userModelRoleChoice,
    spaceModelRoleChoice,
    call,
  };
}

export const availableModel = listPiCatalog().find(
  (entry) => entry.provider === "openrouter" && !entry.placeholder,
)!;
