import type { AdapterContext, ArtifactStore } from "@secondfire/adapter-kit";
import { createAdapterContext } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { runAsSystem, runAsTenant } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";

type Deps = { prisma: PrismaClient; artifacts: ArtifactStore };
const partFields = {
  id: true,
  storageKey: true,
  replacedStorageKey: true,
  writingUntil: true,
  spaceId: true,
  userId: true,
} as const;

async function removePart(
  deps: Deps,
  part: {
    id: string;
    storageKey: string;
    replacedStorageKey: string | null;
    writingUntil: Date | null;
  },
  context: AdapterContext,
) {
  const { id, storageKey, replacedStorageKey, writingUntil } = part;
  for (const key of [storageKey, replacedStorageKey]) {
    if (!key || key.startsWith("pending:")) continue;
    try {
      await deps.artifacts.remove(key, context);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error;
    }
  }
  await deps.prisma.artifactUploadPart.deleteMany({
    where: { id, storageKey, replacedStorageKey, writingUntil },
  });
}

export async function cleanupUploadParts(
  deps: Deps,
  auth: Actor,
  uploadId: string,
  context: AdapterContext,
  keys?: readonly string[],
) {
  await bestEffort(
    "clean staged upload parts",
    runAsTenant(auth, async () => {
      const where = {
        uploadId,
        spaceId: auth.spaceId,
        userId: auth.userId,
        ...(keys ? { storageKey: { in: [...keys] } } : {}),
      };
      const now = new Date();
      const selected = await deps.prisma.artifactUploadPart.findMany({
        where,
        select: { id: true },
      });
      const attempts = { ...where, id: { in: selected.map((part) => part.id) } };
      // In-flight writers will refuse to publish and remove their own reservation.
      await deps.prisma.artifactUploadPart.updateMany({
        where: { ...attempts, expiresAt: { gt: now } },
        data: { expiresAt: now },
      });
      const parts = await deps.prisma.artifactUploadPart.findMany({
        where: { ...attempts, OR: [{ writingUntil: null }, { writingUntil: { lte: now } }] },
        select: partFields,
      });
      for (const part of parts)
        await bestEffort("remove staged upload part", removePart(deps, part, context));
    }),
  );
}

export function sweepExpiredArtifactUploadParts(deps: Deps) {
  return async (signal?: AbortSignal): Promise<number> => {
    let count = 0;
    while (!signal?.aborted) {
      const now = new Date();
      const parts = await runAsSystem("list expired artifact upload reservations", () =>
        deps.prisma.artifactUploadPart.findMany({
          where: {
            OR: [{ writingUntil: { lte: now } }, { writingUntil: null, expiresAt: { lte: now } }],
          },
          orderBy: { expiresAt: "asc" },
          select: partFields,
          take: 200,
        }),
      );
      let removed = 0;
      for (const part of parts) {
        if (signal?.aborted) break;
        const context = createAdapterContext(
          part,
          "artifact-upload-sweep",
          `artifact-upload-sweep:${part.id}`,
        );
        const done = await bestEffort(
          "remove expired artifact upload reservation",
          runAsSystem("remove expired artifact upload reservation", async () => {
            await removePart(deps, part, context);
            return true;
          }),
        );
        if (done) removed += 1;
      }
      count += removed;
      if (removed < 200) break;
    }
    return count;
  };
}
