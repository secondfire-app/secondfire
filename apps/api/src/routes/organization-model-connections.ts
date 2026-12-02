import { loadChatModelConnections } from "@rakazo/adapters";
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

  const membershipKey = (actor: { spaceId: string; userId: string }) => ({
    spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId },
  });

  return {
    available: procedures.available.handler(({ context: { actor } }) =>
      runAsSystem("read organization model choices for a Space member", async () => {
        const membership = await deps.prisma.spaceMember.findUnique({
          where: membershipKey(actor),
          select: { organizationModelConnectionId: true },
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
        const usable = connections.length
          ? (
              await loadChatModelConnections(
                { prisma: deps.prisma, secretStore: deps.secrets },
                actor,
              )
            ).states
          : new Map();
        return {
          connections: connections.filter((row) => usable.has("organization:" + row.id)),
          selectedId: membership?.organizationModelConnectionId ?? null,
          canManage: managed !== null,
          ...(canSelectPractice
            ? {
                canSelectPractice: true,
                practiceModelId: connections.find((row) => row.forPractices)?.id ?? null,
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
            await tx.organizationModelConnection.updateMany({
              where: { organizationId: id, forPractices: true },
              data: { forPractices: false },
            });
            if (input.id) {
              const changed = await tx.organizationModelConnection.updateMany({
                where: { id: input.id.replace(/^organization:/, ""), organizationId: id },
                data: { forPractices: true },
              });
              if (!changed.count) throw new OrganizationModelConnectionNotFoundError();
              await tx.organization.update({
                where: { id },
                data: { practiceModelNoticeAt: null },
              });
            }
            return id;
          }),
        );
        await deps.events?.publishOrganizationChange?.(org);
        return { ok: true as const };
      },
    ),
    select: procedures.select.handler(async ({ context: { actor }, input }) => {
      await runAsSystem("select an organization model for a Space member", () =>
        withTransactionRetry(() =>
          deps.prisma.$transaction(
            async (tx) => {
              const connection = input.id
                ? await tx.organizationModelConnection.findFirst({
                    where: { id: input.id, ...organizationModelConnectionIn(actor) },
                    select: connectionSummary,
                  })
                : null;
              if (input.id && !connection) throw new OrganizationModelConnectionNotFoundError();
              const result = await tx.spaceMember.updateMany({
                where: { spaceId: actor.spaceId, userId: actor.userId },
                data: {
                  organizationModelConnectionId: connection?.id ?? null,
                  organizationModelProvider: connection?.provider ?? null,
                  organizationModelId: connection?.modelId ?? null,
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
                      modelId: connection.modelId,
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
