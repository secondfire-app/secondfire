import {
  bundledDecisionTargets,
  enabledOpenAiCompatibleModelIds,
  koalaPickerAdmits,
  listPiCatalog,
  parseModelSecret,
  serializeModelSecret,
  validateModelAuthAvailability,
  withModelSettings,
} from "@rakazo/adapters";
import type { ModelSettingsSave, ThinkingLevel } from "@rakazo/contracts";
import { canonicalPiProviderId, modelOutputLeavesInputRoom } from "@rakazo/contracts";
import { ClientError, catalogEntryFor, modelSettingsDefaults } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import {
  lockOrganizationMembers,
  lockSpaceSettings,
  managedOrganizationId,
  modelRoleTarget,
  OrganizationAdminRequiredError,
  runAsSystem,
  writeModelRole,
} from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { nextConnectionLabel } from "./model-credentials.js";

export const connectionSummary = { id: true, provider: true, modelId: true, label: true } as const;

type CompanyModelScope = { spaceId: string; userId: string };
type CompanyModelInput = {
  provider: string;
  modelId: string;
  label: string;
  supportsImages?: boolean;
  thinkingLevel?: ThinkingLevel | null;
  connectionId?: string;
  expectedSecretId?: string;
  defaultForActor?: "always" | "ifUnset";
};

async function requireUsablePins(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  actor: CompanyModelScope,
  input: CompanyModelInput,
  additional: string[],
) {
  if (!input.connectionId || input.provider !== "openai-compatible") return;
  const [pin] = await db.$queryRaw<{ blocked: boolean }[]>`
    SELECT koala_company_model_has_pins(${actor.spaceId},${actor.userId},${input.connectionId},${[input.modelId, ...additional]}::text[],${input.defaultForActor ?? null}::text) AS blocked`;
  if (pin?.blocked)
    throw new ClientError(
      "BAD_REQUEST",
      "Un agente, una routine o una scelta salvata usa ancora uno dei modelli rimossi. Scegli prima un altro modello.",
    );
}

export async function prepareOrganizationModel(
  deps: RouterDeps,
  actor: CompanyModelScope,
  input: CompanyModelInput,
  plaintext: string,
  signal?: AbortSignal,
) {
  const provider = canonicalPiProviderId(input.provider);
  if (
    provider !== "openai-compatible" &&
    ![...listPiCatalog(), ...bundledDecisionTargets()].some((entry) => entry.provider === provider)
  )
    throw new ClientError(
      "BAD_REQUEST",
      "Scegli un fornitore presente nel catalogo dei modelli aziendali.",
    );
  const credential = parseModelSecret(plaintext);
  const method = credential.kind === "oauth" ? "oauth" : "api-key";
  const endpoint = credential.kind === "openai_compatible" ? credential.baseUrl : undefined;
  if (!koalaPickerAdmits(input.provider, input.modelId, [method], endpoint))
    throw new ClientError(
      "BAD_REQUEST",
      "Koala non ammette questo modello con il collegamento scelto.",
    );
  const authError = validateModelAuthAvailability(input.provider, input.modelId, plaintext);
  if (authError) throw new ClientError("BAD_REQUEST", authError);
  const enabledModelIds =
    credential.kind === "openai_compatible"
      ? enabledOpenAiCompatibleModelIds(credential, input.modelId).filter(
          (id) =>
            id !== input.modelId &&
            koalaPickerAdmits(input.provider, id, ["api-key"], credential.baseUrl),
        )
      : [];
  await runAsSystem("check company model assignments before replacing a connection", () =>
    requireUsablePins(deps.prisma, actor, input, enabledModelIds),
  );
  const encrypted = await deps.secrets.put(
    plaintext,
    {
      operationId: "organization-model-connection",
      traceId: "organization-model-connection",
      ...actor,
      signal: signal ?? new AbortController().signal,
    },
    { ephemeral: true },
  );
  return { input, encrypted, signal, enabledModelIds };
}

/** The company and the role are rechecked under its membership lock, also for an agent import. */
export async function writeOrganizationModel(
  tx: Prisma.TransactionClient,
  actor: CompanyModelScope,
  prepared: Awaited<ReturnType<typeof prepareOrganizationModel>>,
  imported = false,
) {
  const org = await managedOrganizationId(tx, actor);
  if (!org) throw new OrganizationAdminRequiredError();
  await lockOrganizationMembers(tx, org);
  if ((await managedOrganizationId(tx, actor)) !== org) throw new OrganizationAdminRequiredError();
  const { input, encrypted, signal } = prepared;
  signal?.throwIfAborted();
  if (
    imported &&
    (await tx.organizationModelConnection.findFirst({
      where: { organizationId: org, provider: input.provider },
      select: { id: true },
    }))
  )
    return null;
  const values = {
    provider: input.provider,
    modelId: input.modelId,
    enabledModelIds: prepared.enabledModelIds,
    label: input.label,
    secretId: encrypted.id,
    ciphertext: encrypted.ciphertext,
    ...(input.supportsImages === undefined ? {} : { supportsImages: input.supportsImages }),
  };
  const select = { ...connectionSummary, organizationId: true, secretId: true };
  const id = input.connectionId;
  let row: Prisma.OrganizationModelConnectionGetPayload<{ select: typeof select }>;
  if (id) {
    const current = await tx.organizationModelConnection.findFirst({
      where: { id, organizationId: org, provider: input.provider },
      select: { id: true, secretId: true },
    });
    if (!current)
      throw new ClientError(
        "NOT_FOUND",
        "Il collegamento aziendale da aggiornare non è disponibile.",
      );
    if (input.expectedSecretId && current.secretId !== input.expectedSecretId)
      throw new ClientError("CONFLICT", "Il collegamento è cambiato. Riprova.");
    await requireUsablePins(tx, actor, input, prepared.enabledModelIds);
    row = await tx.organizationModelConnection.update({
      where: { id, organizationId: org, secretId: current.secretId },
      data: values,
      select,
    });
  } else {
    const names = await tx.organizationModelConnection.findMany({
      where: { organizationId: org, provider: input.provider },
      select: { label: true },
    });
    row = await tx.organizationModelConnection.create({
      data: {
        ...values,
        organizationId: org,
        label: nextConnectionLabel(
          values.label,
          names.map((entry) => entry.label),
        ),
      },
      select,
    });
  }
  const selected =
    input.defaultForActor &&
    (await tx.spaceMember.updateMany({
      where: {
        userId: actor.userId,
        spaceId: actor.spaceId,
        ...(input.defaultForActor === "ifUnset"
          ? {
              OR: [
                { organizationModelConnectionId: null },
                { organizationModelConnectionId: row.id },
              ],
            }
          : {}),
      },
      data: {
        organizationModelConnectionId: row.id,
        organizationModelProvider: row.provider,
        organizationModelId: row.modelId,
      },
    }));
  if (selected && selected.count) {
    await lockSpaceSettings(tx, actor);
    const target = await modelRoleTarget(tx, actor);
    if (target.scope === "account")
      await tx.$queryRaw`SELECT 1 FROM "user" WHERE id = ${actor.userId} FOR UPDATE`;
    await writeModelRole(tx, target, "main", {
      primary: {
        provider: row.provider,
        modelId: row.modelId,
        credentialId: "organization:" + row.id,
        thinkingLevel: input.thinkingLevel ?? null,
      },
    });
  }
  return { ...row, isDefault: Boolean(selected && selected.count) };
}

export async function saveOrganizationModel(
  deps: RouterDeps,
  actor: CompanyModelScope,
  input: CompanyModelInput,
  plaintext: string,
  signal?: AbortSignal,
) {
  const prepared = await prepareOrganizationModel(deps, actor, input, plaintext, signal);
  const result = await runAsSystem("save a model connection for an organization admin", () =>
    deps.prisma.$transaction((tx) => writeOrganizationModel(tx, actor, prepared)),
  );
  if (!result) throw new ClientError("NOT_FOUND", "Il collegamento aziendale non è disponibile.");
  await deps.events?.publishOrganizationChange?.(result.organizationId);
  return {
    id: result.id,
    provider: result.provider,
    modelId: result.modelId,
    label: result.label,
    isDefault: result.isDefault,
  };
}

export async function changeCompanyModel(
  deps: RouterDeps,
  actor: CompanyModelScope,
  connectionId: string,
  change: { label: string } | { settings: ModelSettingsSave } | { remove: true },
) {
  const org = await runAsSystem("manage a model of this company", () =>
    deps.prisma.$transaction(async (tx) => {
      const org = await managedOrganizationId(tx, actor);
      if (!org) throw new OrganizationAdminRequiredError();
      await lockOrganizationMembers(tx, org);
      if ((await managedOrganizationId(tx, actor)) !== org)
        throw new OrganizationAdminRequiredError();
      const id = connectionId.replace(/^organization:/, "");
      if ("remove" in change) {
        const removed = await tx.organizationModelConnection.deleteMany({
          where: { id, organizationId: org },
        });
        if (!removed.count)
          throw new ClientError("NOT_FOUND", "Collegamento aziendale non disponibile.");
        return org;
      }
      const row = await tx.organizationModelConnection.findFirst({
        where: { id, organizationId: org },
      });
      if (!row) throw new ClientError("NOT_FOUND", "Collegamento aziendale non disponibile.");
      if ("label" in change) {
        await tx.organizationModelConnection.update({
          where: { id, organizationId: org },
          data: { label: change.label },
        });
      } else {
        const { modelId, settings } = change.settings;
        if (row.modelId !== modelId && !row.enabledModelIds.includes(modelId))
          throw new ClientError("BAD_REQUEST", "Il modello non appartiene a questo collegamento.");
        const defaults = modelSettingsDefaults(
          row.provider,
          catalogEntryFor(listPiCatalog(), row.provider, modelId),
        );
        if (
          (settings.maxTokens !== undefined || settings.contextWindow !== undefined) &&
          !modelOutputLeavesInputRoom(
            settings.maxTokens ?? defaults.maxTokens,
            settings.contextWindow ?? defaults.contextWindow,
          )
        )
          throw new ClientError(
            "BAD_REQUEST",
            "Il massimo di token della risposta deve restare sotto il limite di contesto.",
          );
        const current = parseModelSecret(await deps.secrets.load(row.ciphertext, row.secretId));
        const encrypted = await deps.secrets.put(
          serializeModelSecret(withModelSettings(current, modelId, settings)),
          {
            operationId: "company-model-settings",
            traceId: "company-model-settings",
            userId: actor.userId,
            spaceId: actor.spaceId,
            signal: new AbortController().signal,
          },
          { ephemeral: true },
        );
        const updated = await tx.organizationModelConnection.updateMany({
          where: { id, organizationId: org, secretId: row.secretId },
          data: { secretId: encrypted.id, ciphertext: encrypted.ciphertext },
        });
        if (!updated.count)
          throw new ClientError("CONFLICT", "Il collegamento è cambiato. Riprova.");
      }
      return org;
    }),
  );
  await deps.events?.publishOrganizationChange?.(org);
}
