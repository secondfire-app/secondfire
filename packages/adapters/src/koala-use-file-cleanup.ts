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
import { koalaUseChatFolder } from "./koala-use-file-folders.js";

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
import json,os,sys,shutil
root=os.path.realpath(os.getcwd())
for value in json.loads(sys.argv[1]):
    parts=value.split('/')
    if '..' in parts or '.koala-use' not in parts or os.path.isabs(value): raise ValueError('Invalid private file')
    target=os.path.join(root,value)
    parent=os.path.dirname(target)
    resolved=os.path.realpath(parent)
    if os.path.commonpath([root,resolved])!=root or resolved!=parent: raise ValueError('Invalid private folder')
    if os.path.isdir(target) and not os.path.islink(target): shutil.rmtree(target)
    else:
        try: os.unlink(target)
        except FileNotFoundError: pass
`;
type Folder = {
  spaceId: string;
  threadKey: string;
  generation: number;
  botId: string | null;
  botKey: string;
  computerIds: string[];
};

async function removeFromComputer(
  deps: Deps,
  computer: NonNullable<Awaited<ReturnType<PrismaClient["computer"]["findUnique"]>>>,
  paths: string[],
  context: AdapterContext,
) {
  if (!deps.home.koalaRemoveFiles) throw new Error("Home file removal unavailable");
  if (computer.state === "running" && computer.providerRef) {
    const ref = toComputerRef(computer);
    if (deps.sandbox.koalaRemoveWorkspaceFiles)
      await deps.sandbox.koalaRemoveWorkspaceFiles(ref, paths, context);
    else {
      let success = false;
      for await (const event of deps.sandbox.execute(
        ref,
        {
          argv: ["python3", "-c", REMOVE_PROGRAM, JSON.stringify(paths)],
          cwd: "/",
          timeoutMs: 10_000,
        },
        context,
      ))
        if (event.type === "exit") success = event.code === 0;
      if (!success)
        throw new Error(
          "Private folder removal failed; Python 3 and the workspace root are required.",
        );
    }
  } else if (!["stopped", "suspended", "error"].includes(computer.state)) {
    throw new Error("Computer is changing state; retry private file removal");
  }
  await deps.home.koalaRemoveFiles(computer.homeKey, paths, context);
}
function cleanupContext(
  spaceId: string,
  botId: string | null,
  operationId: string,
): AdapterContext {
  return {
    spaceId,
    userId: "system",
    botId: botId ?? undefined,
    operationId,
    traceId: operationId,
    signal: AbortSignal.timeout(20_000),
  };
}
function logRetry(error: unknown) {
  getLogger().warn("private chat file cleanup will retry", {
    reason: error instanceof Error ? error.message : String(error),
  });
}

/** The database outbox is the queue. Tombstones remain, but a completed cleanup is never polled again. */
export function koalaUsePurgeFiles(deps: Deps, spaceId?: string) {
  return runAsSystem(
    "purge chat-owned folders already inaccessible after source deletion",
    async () => {
      const folders = await deps.prisma.$queryRaw<Folder[]>`
      SELECT * FROM koala_use_file_cleanup q WHERE q."purgedAt" IS NULL
        AND (${spaceId ?? null}::text IS NULL OR q."spaceId"=${spaceId ?? null})
        AND NOT EXISTS (SELECT 1 FROM koala_use_file_writes w WHERE w."spaceId"=q."spaceId" AND w."threadKey"=q."threadKey" AND w.generation=q.generation AND w."expiresAt">clock_timestamp())
      ORDER BY q."createdAt" LIMIT 100`;
      for (const folder of folders) {
        try {
          const current = folder.botId
            ? await deps.prisma.bot.findUnique({
                where: { id: folder.botId },
                select: { computerId: true },
              })
            : null;
          const ids = [
            ...new Set([
              ...folder.computerIds,
              ...(current?.computerId ? [current.computerId] : []),
            ]),
          ];
          const computers = await deps.prisma.computer.findMany({ where: { id: { in: ids } } });
          const paths = [
            koalaUseChatFolder("", folder.threadKey, folder.generation),
            koalaUseChatFolder(`bots/${folder.botKey}`, folder.threadKey, folder.generation),
          ];
          const context = cleanupContext(
            folder.spaceId,
            folder.botId,
            `koala-use-folder:${folder.threadKey}:${folder.generation}`,
          );
          for (const computer of computers)
            await removeFromComputer(deps, computer, paths, context);
          await deps.prisma.$queryRaw`UPDATE koala_use_origins SET "purgedAt"=clock_timestamp()
          WHERE kind='file' AND "spaceId"=${folder.spaceId} AND "removedAt" IS NOT NULL
            AND EXISTS (SELECT 1 FROM unnest(${paths}::text[]) p WHERE "filePath"=p OR strpos("filePath",p||'/')=1)`;
          await deps.prisma.$queryRaw`UPDATE koala_use_file_cleanup SET "purgedAt"=clock_timestamp()
          WHERE "spaceId"=${folder.spaceId} AND "threadKey"=${folder.threadKey} AND generation=${folder.generation}
            AND NOT EXISTS (SELECT 1 FROM bots b WHERE b.id=${folder.botId} AND b."computerId" IS NOT NULL AND NOT (b."computerId"=ANY(${ids}::text[])))`;
        } catch (error) {
          logRetry(error);
        }
      }
      // Legacy tombstones and artifact storage are independent of live folder generations.
      const rows = await deps.prisma.$queryRaw<Tombstone[]>`
      SELECT kind,"itemId","spaceId","botId","fileComputerId","filePath","artifactStorageKey","removedAt"
      FROM koala_use_origins WHERE "removedAt" IS NOT NULL AND "purgedAt" IS NULL AND kind IN ('file','artifact')
        AND (${spaceId ?? null}::text IS NULL OR "spaceId"=${spaceId ?? null})
      ORDER BY "removedAt" LIMIT 100`;
      for (const row of rows) {
        try {
          const context = cleanupContext(row.spaceId, row.botId, `koala-use-cleanup:${row.itemId}`);
          if (row.kind === "artifact" && row.artifactStorageKey)
            await deps.artifacts.remove(row.artifactStorageKey, context);
          if (row.kind === "file" && row.filePath && row.fileComputerId) {
            const computer = await deps.prisma.computer.findUnique({
              where: { id: row.fileComputerId },
            });
            if (computer) await removeFromComputer(deps, computer, [row.filePath], context);
          }
          await deps.prisma.$queryRaw`UPDATE koala_use_origins SET "purgedAt"=clock_timestamp()
          WHERE kind=${row.kind} AND "itemId"=${row.itemId} AND "removedAt"=${row.removedAt}`;
        } catch (error) {
          logRetry(error);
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
