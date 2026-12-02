import { loadChatModelConnections } from "@rakazo/adapters";
import type { KoalaMemoryWriterPreviewDto, KoalaMemoryWriterSwitchDto } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import {
  koalaMemoryWriterMayManage,
  koalaMemoryWriterSetting,
  koalaMemoryWriterStopped,
  latestKoalaMemoryWriterPreview,
  recordSecurityEvent,
  requestKoalaMemoryWriterPreview,
  setKoalaMemoryWriter,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental. The space switch
 * and the count before the passage, in Settings → Labs. The database decides who changes the
 * switch and who reads a count: the owner and the company administrators.
 */
export function koalaMemoryWriterRoutes({ authed, deps }: RouterContext) {
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  async function choices(actor: { spaceId: string; userId: string }) {
    const { states } = await loadChatModelConnections(
      { prisma: deps.prisma, secretStore: deps.secrets },
      actor,
    );
    return [...states.values()].flatMap(({ credential, models }) =>
      models.map(({ modelId }) => ({
        connectionId: credential.id.slice("organization:".length),
        modelId,
        label: credential.label + " · " + modelId,
      })),
    );
  }
  const status = async (actor: {
    spaceId: string;
    userId: string;
  }): Promise<KoalaMemoryWriterSwitchDto> => {
    const own = scope(actor);
    const [setting, canManage] = await Promise.all([
      koalaMemoryWriterSetting(deps.prisma, own.spaceId),
      koalaMemoryWriterMayManage(deps.prisma, own),
    ]);
    const available = canManage ? await choices(own) : [];
    const selected = available.find(
      (row) =>
        row.connectionId === setting.companyConnectionId && row.modelId === setting.companyModelId,
    );
    return {
      enabled: setting.enabled,
      canManage,
      lentByMe: false,
      ...(canManage ? { choices: available, modelChoice: selected ?? null } : {}),
      // Told to the people who manage the space only, and never inside a chat.
      stopped:
        canManage &&
        setting.enabled &&
        (!selected || (await koalaMemoryWriterStopped(deps.prisma, own.spaceId))),
    };
  };
  const preview = async (actor: {
    spaceId: string;
    userId: string;
  }): Promise<{ preview: KoalaMemoryWriterPreviewDto | null }> => {
    // Row security shows a count to the space's managers only: anyone else reads nothing.
    const found = await latestKoalaMemoryWriterPreview(deps.prisma, actor.spaceId);
    return {
      preview: found
        ? {
            status: found.status,
            counts: found.counts,
            error: found.error,
            createdAt: new Date(found.createdAt).toISOString(),
            finishedAt: found.finishedAt ? new Date(found.finishedAt).toISOString() : null,
          }
        : null,
    };
  };
  return {
    koalaMemoryWriter: {
      get: authed.koalaMemoryWriter.get.handler(({ context }) => status(context.actor)),
      set: authed.koalaMemoryWriter.set.handler(async ({ context, input }) => {
        const own = scope(context.actor);
        const before = await koalaMemoryWriterSetting(deps.prisma, own.spaceId);
        if (input.enabled && (await koalaMemoryWriterMayManage(deps.prisma, own))) {
          const selected = input.modelChoice;
          if (
            !selected ||
            !(await choices(own)).some(
              (row) =>
                row.connectionId === selected.connectionId && row.modelId === selected.modelId,
            )
          )
            throw new ClientError(
              "BAD_REQUEST",
              "Seleziona un modello aziendale disponibile per lo scrittore.",
              "KOALA_WRITER_NEEDS_MODEL",
            );
        }
        await setKoalaMemoryWriter(deps.prisma, own, input.enabled, input.modelChoice);
        if (
          before.enabled !== input.enabled ||
          (input.enabled &&
            (input.modelChoice?.modelId !== before.companyModelId ||
              input.modelChoice?.connectionId !== before.companyConnectionId))
        )
          await recordSecurityEvent({
            type: input.enabled ? "koala.memory.writer.enabled" : "koala.memory.writer.disabled",
            userId: own.userId,
            spaceId: own.spaceId,
            metadata: { kind: "space" },
          });
        return status(context.actor);
      }),
      preview: authed.koalaMemoryWriter.preview.handler(({ context }) => preview(context.actor)),
      requestPreview: authed.koalaMemoryWriter.requestPreview.handler(async ({ context }) => {
        await requestKoalaMemoryWriterPreview(deps.prisma, scope(context.actor));
        return preview(context.actor);
      }),
    },
  };
}
