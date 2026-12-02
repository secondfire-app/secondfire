import { koalaPickerAdmits, loadChatModelConnections, parseModelSecret } from "@rakazo/adapters";
import { ClientError } from "@rakazo/core";
import {
  accountPreferencesChangesScope,
  koalaCanSelectPracticeModel,
  koalaDelegatedOrganization,
  lockSpaceSettings,
  managedOrganizationId,
  modelRoleTarget,
  OrganizationAdminRequiredError,
  organizationModelConnectionIn,
  Prisma,
  runAsSystem,
  withTransactionRetry,
  writeModelRole,
} from "@rakazo/db";
import {
  changeCompanyModel,
  connectionSummary,
  saveOrganizationModel,
} from "../models/company-models.js";
import { createModelConnector } from "../models/model-credentials.js";
import type { RouterContext } from "./context.js";

class OrganizationModelConnectionNotFoundError extends ClientError {
  constructor() {
    super("NOT_FOUND", "Organization model connection not found");
  }
}

export function organizationModelConnectionRoutes({ deps, authed, codexCatalog }: RouterContext) {
  const { verifyModelConnection } = createModelConnector(deps, codexCatalog);
  const procedures = authed.models.organizationConnections;

  const practiceModels = async (
    db: Pick<typeof deps.prisma, "$queryRaw">,
    actor: { spaceId: string; userId: string },
  ) => {
    const rows = await db.$queryRaw<
      {
        id: string;
        connectionId: string;
        provider: string;
        modelId: string;
        label: string;
        selected: boolean;
        secretId: string;
        ciphertext: string;
      }[]
    >`SELECT * FROM koala_practice_model_candidates(${actor.spaceId},${actor.userId})`;
    const admitted = [];
    const materials = new Map<string, ReturnType<typeof parseModelSecret>>();
    for (const row of rows) {
      let secret = materials.get(row.connectionId);
      if (!secret) {
        try {
          secret = parseModelSecret(await deps.secrets.load(row.ciphertext, row.secretId));
        } catch {
          continue;
        }
        materials.set(row.connectionId, secret);
      }
      if (secret.kind === "oauth" && secret.reconnectRequired) continue;
      if (
        koalaPickerAdmits(
          row.provider,
          row.modelId,
          [secret.kind === "oauth" ? "oauth" : "api-key"],
          secret.kind === "openai_compatible" ? secret.baseUrl : undefined,
        )
      ) {
        admitted.push({
          id: row.id,
          connectionId: row.connectionId,
          label: row.label,
          selected: row.selected,
        });
      }
    }
    return admitted;
  };
  const membershipKey = (actor: { spaceId: string; userId: string }) => ({
    spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId },
  });

  return {
    available: procedures.available.handler(({ context: { actor } }) =>
      runAsSystem("read organization model choices for a Space member", async () => {
        const membership = await deps.prisma.spaceMember.findUnique({
          where: membershipKey(actor),
          select: { organizationModelConnectionId: true, organizationModelId: true },
        });
        const [connections, managed] = membership
          ? await Promise.all([
              deps.prisma.organizationModelConnection.findMany({
                where: organizationModelConnectionIn(actor),
                select: { ...connectionSummary, forPractices: true },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              }),
              managedOrganizationId(deps.prisma, actor),
            ])
          : ([[], null] as const);
        const canSelectPractice =
          Boolean(managed) ||
          Boolean(membership && (await koalaCanSelectPracticeModel(deps.prisma, actor)));
        const practiceOptions = canSelectPractice ? await practiceModels(deps.prisma, actor) : [];
        const { states: usable } = await loadChatModelConnections(
          { prisma: deps.prisma, secretStore: deps.secrets },
          actor,
        );
        return {
          connections: connections.flatMap((row) => {
            const state = usable.get("organization:" + row.id);
            return state
              ? [{ ...row, modelId: state.credential.defaultModel ?? state.models[0]!.modelId }]
              : [];
          }),
          modelOptions: [...usable.values()].flatMap((state) =>
            state.models.map((model) => ({
              id: state.credential.id.slice("organization:".length),
              modelId: model.modelId,
              label: state.credential.label + " · " + model.modelId,
            })),
          ),
          selectedModelId: membership?.organizationModelId ?? null,
          selectedId: membership?.organizationModelConnectionId ?? null,
          canManage: managed !== null,
          ...(canSelectPractice
            ? {
                canSelectPractice: true,
                practiceOptions: practiceOptions.map(({ id, label }) => ({ id, label })),
                practiceModelId: practiceOptions.find((row) => row.selected)?.id ?? null,
              }
            : {}),
          ...(managed
            ? {
                practiceModelNotice: Boolean(
                  (
                    await deps.prisma.organization.findUnique({
                      where: { id: managed },
                      select: { practiceModelNoticeAt: true },
                    })
                  )?.practiceModelNoticeAt,
                ),
              }
            : {}),
        };
      }),
    ),
    selectForPractices: procedures.selectForPractices.handler(
      async ({ context: { actor }, input }) => {
        const org = await runAsSystem("select the company model for practice chats", () =>
          deps.prisma.$transaction(async (tx) => {
            const id = await koalaDelegatedOrganization(tx, actor, "practice_model", null, true);
            const choice = input.id?.replace(/^organization:/, "") ?? null;
            if (choice) {
              const admitted = await practiceModels(tx, actor);
              const exact = admitted.find((item) => item.id === choice);
              // Older clients identify a connection. PostgreSQL accepts that only for a single-model key.
              if (!exact && !admitted.some((item) => item.connectionId === choice))
                throw new OrganizationModelConnectionNotFoundError();
            }
            const [changed] = await tx.$queryRaw<{ ok: boolean }[]>`
              SELECT koala_choose_practice_model(${actor.spaceId},${actor.userId},${choice}::text) AS ok`;
            if (!changed?.ok) throw new OrganizationModelConnectionNotFoundError();
            return id;
          }),
        );
        await deps.events?.publishOrganizationChange?.(org);
        return { ok: true as const };
      },
    ),
    select: procedures.select.handler(async ({ context: { actor }, input }) => {
      const available = input.id
        ? (
            await loadChatModelConnections(
              { prisma: deps.prisma, secretStore: deps.secrets },
              actor,
            )
          ).states.get("organization:" + input.id)
        : undefined;
      const modelId = input.modelId ?? available?.credential.defaultModel;
      if (
        input.id &&
        (!available || !modelId || !available.models.some((model) => model.modelId === modelId))
      )
        throw new OrganizationModelConnectionNotFoundError();
      await runAsSystem("select an organization model for a Space member", () =>
        withTransactionRetry(() =>
          deps.prisma.$transaction(
            async (tx) => {
              const connection = input.id
                ? await tx.organizationModelConnection.findFirst({
                    where: {
                      id: input.id,
                      grantedModels: { some: { modelId: modelId! } },
                      ...organizationModelConnectionIn(actor),
                    },
                    select: connectionSummary,
                  })
                : null;
              if (input.id && !connection) throw new OrganizationModelConnectionNotFoundError();
              const result = await tx.spaceMember.updateMany({
                where: { spaceId: actor.spaceId, userId: actor.userId },
                data: {
                  organizationModelConnectionId: connection?.id ?? null,
                  organizationModelProvider: connection?.provider ?? null,
                  organizationModelId: connection ? modelId : null,
                },
              });
              if (!result.count) throw new OrganizationModelConnectionNotFoundError();
              await lockSpaceSettings(tx, actor);
              const target = await modelRoleTarget(tx, actor);
              if (target.scope === "account")
                await tx.$queryRaw`SELECT 1 FROM "user" WHERE id = ${actor.userId} FOR UPDATE`;
              await writeModelRole(tx, target, "main", {
                primary: connection
                  ? {
                      provider: connection.provider,
                      modelId: modelId!,
                      credentialId: "organization:" + connection.id,
                    }
                  : null,
              });
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          ),
        ),
      );
      await deps.events?.publishSpaceChange?.(
        accountPreferencesChangesScope(actor.userId),
        "preferences",
      );
      return { ok: true as const };
    }),
    list: procedures.list.handler(({ context: { actor } }) =>
      runAsSystem("list model connections for an organization admin", () =>
        deps.prisma.$transaction(async (tx) => {
          const organizationId = await managedOrganizationId(tx, actor);
          if (!organizationId) throw new OrganizationAdminRequiredError();
          return tx.organizationModelConnection.findMany({
            where: { organizationId },
            select: connectionSummary,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
        }),
      ),
    ),
    create: procedures.create.handler(async ({ context: { actor }, input, signal }) => {
      const organizationId = await runAsSystem(
        "authorize organization model connection setup",
        () => managedOrganizationId(deps.prisma, actor),
      );
      if (!organizationId) throw new OrganizationAdminRequiredError();

      const { plaintext } = await verifyModelConnection(
        actor,
        { ...input, credentialId: null },
        signal,
      );
      return saveOrganizationModel(deps, actor, input, plaintext, signal);
    }),
    remove: procedures.remove.handler(async ({ context: { actor }, input }) => {
      await changeCompanyModel(deps, actor, input.id, { remove: true });
      return { ok: true as const };
    }),
  };
}
