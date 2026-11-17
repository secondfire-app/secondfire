import type {
  AdapterContext,
  AgentHomeStore,
  ArtifactStore,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { toComputerRef } from "./computer-support.js";

type Deps = {
  prisma: PrismaClient;
  home: AgentHomeStore;
  sandbox: SandboxProvider;
  artifacts: ArtifactStore;
};
type Tombstone = {
  kind: string;
  itemId: string;
  spaceId: string;
  botId: string | null;
  fileComputerId: string | null;
  filePath: string | null;
  artifactStorageKey: string | null;
  removedAt: Date;
};
const REMOVE_PROGRAM = `# koala-use-files-remove
import json,os,sys
root=os.path.realpath(os.getcwd())
for value in json.loads(sys.argv[1]):
    parts=value.split('/')
    if '..' in parts or '.koala-use' not in parts or os.path.isabs(value): raise ValueError('Invalid private file')
    target=os.path.join(root,value)
    parent=os.path.dirname(target)
    resolved=os.path.realpath(parent)
    if os.path.commonpath([root,resolved])!=root or resolved!=parent: raise ValueError('Invalid private folder')
    try: os.unlink(target)
    except FileNotFoundError: pass
`;
/** Tombstones are never removed here: restoring an older computer snapshot must not revive a file. */
export function koalaUsePurgeFiles(deps: Deps, spaceId?: string) {
  return runAsSystem(
    "purge chat-owned files already marked inaccessible by their source deletion",
    async () => {
      const rows = await deps.prisma.$queryRaw<Tombstone[]>`
      SELECT kind,"itemId","spaceId","botId","fileComputerId","filePath","artifactStorageKey","removedAt"
      FROM koala_use_origins WHERE "removedAt" IS NOT NULL AND kind IN ('file','artifact')
        AND (${spaceId ?? null}::text IS NULL OR "spaceId"=${spaceId ?? null})
        AND ("purgedAt" IS NULL OR "purgedAt"<clock_timestamp()-interval '1 hour')
      ORDER BY "purgedAt" NULLS FIRST,"removedAt" LIMIT 100`;
      for (const row of rows) {
        try {
          await deps.prisma.$transaction(
            async (tx) => {
              await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${row.itemId},0))::text`;
              const [current] = await tx.$queryRaw<
                Array<{ removed: boolean }>
              >`SELECT "removedAt"=${row.removedAt} AS removed
            FROM koala_use_origins WHERE kind=${row.kind} AND "itemId"=${row.itemId} FOR UPDATE`;
              if (!current?.removed) return;
              const computer = row.fileComputerId
                ? await tx.computer.findUnique({ where: { id: row.fileComputerId } })
                : null;
              const context: AdapterContext = {
                spaceId: row.spaceId,
                userId: computer?.userId ?? "system",
                botId: row.botId ?? undefined,
                operationId: `koala-use-cleanup:${row.itemId}`,
                traceId: row.itemId,
                signal: AbortSignal.timeout(20_000),
              };
              if (row.kind === "artifact" && row.artifactStorageKey)
                await deps.artifacts.remove(row.artifactStorageKey, context);
              if (row.kind === "file" && row.filePath && computer) {
                if (!deps.home.koalaRemoveFiles) throw new Error("Home file removal unavailable");
                if (computer.state === "running" && computer.providerRef) {
                  const ref = toComputerRef(computer);
                  if (deps.sandbox.koalaRemoveWorkspaceFiles)
                    await deps.sandbox.koalaRemoveWorkspaceFiles(ref, [row.filePath], context);
                  else {
                    let success = false;
                    for await (const event of deps.sandbox.execute(
                      ref,
                      {
                        argv: ["python3", "-c", REMOVE_PROGRAM, JSON.stringify([row.filePath])],
                        timeoutMs: 10_000,
                      },
                      context,
                    ))
                      if (event.type === "exit") success = event.code === 0;
                    if (!success) throw new Error("Private file removal failed");
                  }
                } else if (!["stopped", "suspended", "error"].includes(computer.state)) {
                  throw new Error("Computer is changing state; retry private file removal");
                }
                await deps.home.koalaRemoveFiles(computer.homeKey, [row.filePath], context);
              }
              await tx.$queryRaw`UPDATE koala_use_origins SET "purgedAt"=clock_timestamp()
            WHERE kind=${row.kind} AND "itemId"=${row.itemId} AND "removedAt"=${row.removedAt}`;
            },
            { timeout: 30_000 },
          );
        } catch (error) {
          getLogger().warn("private chat file cleanup will retry", {
            kind: row.kind,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      }
    },
  );
}
export function koalaUseHomeSweeper(deps: Deps, sweep?: () => Promise<void>) {
  return async () => {
    await koalaUsePurgeFiles(deps);
    await sweep?.();
  };
}
