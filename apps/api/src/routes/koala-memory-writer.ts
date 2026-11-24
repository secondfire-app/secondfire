import type { KoalaMemoryWriterPreviewDto, KoalaMemoryWriterSwitchDto } from "@rakazo/contracts";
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
  const status = async (actor: {
    spaceId: string;
    userId: string;
  }): Promise<KoalaMemoryWriterSwitchDto> => {
    const own = scope(actor);
    const [setting, canManage] = await Promise.all([
      koalaMemoryWriterSetting(deps.prisma, own.spaceId),
      koalaMemoryWriterMayManage(deps.prisma, own),
    ]);
    return {
      enabled: setting.enabled,
      canManage,
      lentByMe: setting.enabled && setting.modelUserId === own.userId,
      // Told to the people who manage the space only, and never inside a chat.
      stopped: canManage && (await koalaMemoryWriterStopped(deps.prisma, own.spaceId)),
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
        await setKoalaMemoryWriter(deps.prisma, own, input.enabled);
        if (before.enabled !== input.enabled)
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
