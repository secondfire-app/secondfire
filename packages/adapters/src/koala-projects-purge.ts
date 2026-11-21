import type { AdapterContext, ArtifactStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { purgeKoalaDeletedProjects } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";

/**
 * Koala fork, progetti (21/11/2026): a project deleted more than 30 days ago leaves «Eliminati di
 * recente» for good. The rows go in one system transaction; the stored files of its documents
 * follow, one by one. A file the store cannot remove now is logged: its row is already gone.
 */
type Deps = { prisma: PrismaClient; artifacts: Pick<ArtifactStore, "remove"> };
export const KOALA_PROJECT_PURGE_EVERY_MS = 10 * 60_000;

function purgeContext(spaceId: string, projectId: string): AdapterContext {
  const operationId = `koala-project-purge:${projectId}`;
  return {
    spaceId,
    userId: "system",
    operationId,
    traceId: operationId,
    signal: AbortSignal.timeout(20_000),
  };
}

export async function koalaPurgeDeletedProjects(deps: Deps, now = new Date()) {
  const purged = await purgeKoalaDeletedProjects(deps.prisma, { now });
  for (const project of purged) {
    for (const key of project.storageKeys) {
      try {
        await deps.artifacts.remove(key, purgeContext(project.spaceId, project.id));
      } catch (error) {
        getLogger().warn("koala.project.purge_file_failed", {
          "project.id": project.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    getLogger().info("koala.project.purged", {
      "project.id": project.id,
      "space.id": project.spaceId,
      files: project.storageKeys.length,
    });
  }
  return purged;
}

/** Runs beside the home storage sweep of the reconciler, at most every 10 minutes. */
export function koalaProjectsSweeper(
  deps: Deps,
  sweep?: () => Promise<void>,
  every = KOALA_PROJECT_PURGE_EVERY_MS,
) {
  let last = 0;
  return async () => {
    try {
      if (Date.now() - last >= every) {
        last = Date.now();
        await koalaPurgeDeletedProjects(deps);
      }
    } finally {
      await sweep?.();
    }
  };
}
