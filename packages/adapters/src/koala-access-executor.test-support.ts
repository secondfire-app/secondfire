import { isDeepStrictEqual } from "node:util";
import type { SecretStore } from "@rakazo/adapter-kit";
import { organizationModelConnectionIn } from "@rakazo/db";
import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { withKoalaFileFixture } from "./koala-use.test-support.js";
import { createRunExecutor as createExecutor } from "./runs/executor/executor.js";

/** Existing non-permission unit suites explicitly run as an owner with full access.
 * PostgreSQL suites use the real executor and permission tables instead of this fixture.
 */
export function createRunExecutor({
  testCompanyScope: companyScope,
  ...deps
}: Parameters<typeof createExecutor>[0] & {
  testCompanyScope?: { userId: string; spaceId: string };
}) {
  const prisma = withKoalaFullAccessFixture(deps.prisma, { computerRows: true });
  const sandbox = withKoalaFileFixture(deps.sandbox);
  if (!companyScope) return createExecutor({ ...deps, prisma, sandbox });
  // These tool fixtures declare a concrete model in deploymentSettings. Supply that
  // same model through an organization row, as the real executor now requires.
  const connection = async () => {
    const saved = await prisma.deploymentSettings.findUnique({ where: { id: "default" } });
    return saved?.defaultModelId && saved.defaultModelProvider
      ? testCompanyModelRow(companyScope, {
          provider: saved.defaultModelProvider,
          modelId: saved.defaultModelId,
        })
      : undefined;
  };
  const lookup = {
    findFirst: async (args: { where: Record<string, unknown> }) =>
      (await connection())?.findFirst(args) ?? null,
    findMany: async (args: { where: Record<string, unknown> }) =>
      (await connection())?.findMany(args) ?? [],
  };
  const companyDb = new Proxy(prisma, {
    get(target, key, receiver) {
      return key === "organizationModelConnection" ? lookup : Reflect.get(target, key, receiver);
    },
  });
  const secretStore = new Proxy(deps.secretStore ?? ({} as SecretStore), {
    get(target, key, receiver) {
      if (key !== "load") return Reflect.get(target, key, receiver);
      return (ciphertext: string, context: Parameters<SecretStore["load"]>[1]) =>
        ciphertext === "fixture-company-ciphertext" && context === "fixture-company-secret"
          ? Promise.resolve(deps.deploymentModelKey ?? "fixture-company-key")
          : target.load(ciphertext, context);
    },
  });
  return createExecutor({ ...deps, prisma: companyDb, sandbox, secretStore });
}

/** A single company connection, for executor tests whose subject is the tool called by a run. */
export async function testCompanyModel(
  secretStore: Pick<SecretStore, "put">,
  scope: { spaceId: string; userId: string },
  model: { provider: string; modelId: string },
  key: string,
) {
  const encrypted = await secretStore.put(
    key,
    {
      ...scope,
      operationId: "test-company-model",
      traceId: "test-company-model",
      signal: new AbortController().signal,
    },
    { ephemeral: true },
  );
  return testCompanyModelRow(scope, model, encrypted);
}

export function testCompanyModelRow(
  scope: { spaceId: string; userId: string },
  model: {
    provider: string;
    modelId: string;
    supportsImages?: boolean;
    otherGrantedModels?: readonly string[];
  },
  encrypted = { id: "fixture-company-secret", ciphertext: "fixture-company-ciphertext" },
  connectionId = "fixture-company-model",
) {
  const row = {
    ...model,
    id: connectionId,
    organizationId: "fixture-company",
    secretId: encrypted.id,
    ciphertext: encrypted.ciphertext,
    label: "Company model",
    supportsImages: model.supportsImages ?? false,
    grantedModels: [...new Set([model.modelId, ...(model.otherGrantedModels ?? [])])].map(
      (modelId) => ({ modelId }),
    ),
    createdAt: new Date(0),
  };
  const expected = organizationModelConnectionIn(scope).organization;
  const matches = ({ where }: { where: Record<string, unknown> }) =>
    isDeepStrictEqual(where.organization, expected) &&
    (!where.id || where.id === row.id) &&
    (!where.provider || where.provider === model.provider) &&
    (!where.modelId || where.modelId === model.modelId) &&
    (!where.grantedModels ||
      row.grantedModels.some((grant) => isDeepStrictEqual(where.grantedModels, { some: grant })));
  return {
    findFirst: async (args: { where: Record<string, unknown> }) => (matches(args) ? row : null),
    findMany: async (args: { where: Record<string, unknown> }) => (matches(args) ? [row] : []),
  };
}

export function testCompanyModelRows(tables: ReturnType<typeof testCompanyModelRow>[]) {
  const findMany = async (args: { where: Record<string, unknown> }) =>
    (await Promise.all(tables.map((table) => table.findMany(args)))).flat();
  return {
    findMany,
    findFirst: async (args: Parameters<typeof findMany>[0]) => (await findMany(args))[0] ?? null,
  };
}
