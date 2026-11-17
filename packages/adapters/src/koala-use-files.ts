import { createHash } from "node:crypto";
import path from "node:path";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import type { ComputerMode } from "@rakazo/contracts";
import type { KoalaUseOrigin, Prisma, PrismaClient } from "@rakazo/db";
import {
  koalaUseEditApproved,
  koalaUseEditAudience,
  koalaUseEditVersion,
  koalaUseMetadata,
  koalaUseOrigin,
  koalaUseRecordOrigin,
} from "@rakazo/db";
import { normalizeWorkspacePath, resolveBotWorkspacePath } from "./computer-support.js";
import { koalaUseAttachmentOrigin } from "./koala-use-attachments.js";
import { koalaUseChatFolder } from "./koala-use-file-folders.js";
import { koalaUseFileWriteLease } from "./koala-use-file-write.js";

export const KOALA_USE_FILE_NOT_FOUND = "File not found";
const RESERVED = ".koala-use";
export type KoalaUseFileWorkspace = {
  prisma?: PrismaClient;
  human?: boolean;
  botId: string;
  computerMode: ComputerMode;
  computer: () => Promise<ComputerRef>;
  context: AdapterContext;
};

/** Runs inside the provider workspace, with arguments passed separately from program text. */
export const KOALA_USE_REALPATH_PROGRAM = `# koala-use-files
import json,os,sys
root=os.path.realpath(os.getcwd())
result=[]
for value in json.loads(sys.argv[1]):
    target=os.path.realpath(os.path.join(root,value))
    result.append(os.path.relpath(target,root) if os.path.commonpath([root,target])==root else None)
print(json.dumps(result))
`;

/** Providers without a resolver use one fixed, read-only command. Failure never grants access. */
export async function koalaUseResolvePaths(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  paths: string[],
) {
  const computer = await workspace.computer();
  if (sandbox.koalaResolveWorkspacePaths)
    return sandbox.koalaResolveWorkspacePaths(computer, paths, workspace.context);
  let output = "";
  let success = false;
  for await (const event of sandbox.execute(
    computer,
    {
      argv: ["python3", "-c", KOALA_USE_REALPATH_PROGRAM, JSON.stringify(paths)],
      timeoutMs: 10_000,
    },
    workspace.context,
  )) {
    if (event.type === "stdout") {
      output += event.data;
      if (output.length > 1_000_000) throw new Error(KOALA_USE_FILE_NOT_FOUND);
    }
    if (event.type === "exit") success = event.code === 0;
  }
  if (!success) throw new Error(KOALA_USE_FILE_NOT_FOUND);
  const parsed: unknown = JSON.parse(output);
  if (
    !Array.isArray(parsed) ||
    parsed.length !== paths.length ||
    parsed.some((value) => value !== null && typeof value !== "string")
  )
    throw new Error(KOALA_USE_FILE_NOT_FOUND);
  return parsed as Array<string | null>;
}
function within(value: string, root: string) {
  return value === root || value.startsWith(`${root}/`);
}
function safeRelative(value: string, internal = false) {
  if (
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value) ||
    value.includes("\\") ||
    value.includes("\0") ||
    value.startsWith("~")
  )
    throw new Error(KOALA_USE_FILE_NOT_FOUND);
  const segments = value.split("/");
  if (segments.includes("..") || (!internal && segments.includes(RESERVED)))
    throw new Error(KOALA_USE_FILE_NOT_FOUND);
  return segments.filter((segment) => segment && segment !== ".").join("/");
}
function normalizeRequested(workspace: KoalaUseFileWorkspace, requested: string) {
  try {
    return safeRelative(
      normalizeWorkspacePath(resolveBotWorkspacePath("dedicated", workspace.botId, requested)),
    );
  } catch {
    throw new Error(KOALA_USE_FILE_NOT_FOUND);
  }
}
async function scope(workspace: KoalaUseFileWorkspace, forWrite = false) {
  const origin =
    workspace.prisma && workspace.context.runId
      ? await koalaUseOrigin(workspace.prisma, workspace.context, forWrite)
      : null;
  const home = resolveBotWorkspacePath(workspace.computerMode, workspace.botId, "");
  const privateRoot = origin?.personal
    ? koalaUseChatFolder(home, origin.sourceThreadId, origin.fileGeneration)
    : null;
  if (privateRoot && workspace.prisma) {
    const [access] = await workspace.prisma.$queryRaw<Array<{ allowed: boolean }>>`
      SELECT ${origin!.sourceThreadId} IN (SELECT koala_use_full_threads(${workspace.context.userId})) AS allowed`;
    if (!origin?.personal || access?.allowed !== true) throw new Error(KOALA_USE_FILE_NOT_FOUND);
  }
  return { origin, home, privateRoot };
}
function allowedCanonical(value: string | null, privateRoot: string | null) {
  if (value === null) return false;
  try {
    safeRelative(value, true);
  } catch {
    return false;
  }
  return (
    !value.split("/").includes(RESERVED) || (privateRoot !== null && within(value, privateRoot))
  );
}
async function computerKey(workspace: KoalaUseFileWorkspace) {
  const [row] = await workspace.prisma!.$queryRaw<Array<{ id: string }>>`
    SELECT COALESCE("computerId",id) AS id /* koala_use_file_computer */ FROM bots
    WHERE id=${workspace.botId} AND "spaceId"=${workspace.context.spaceId}`;
  if (!row) throw new Error(KOALA_USE_FILE_NOT_FOUND);
  return row.id;
}
function itemId(computerId: string, stored: string) {
  return createHash("sha256")
    .update(JSON.stringify([computerId, stored]))
    .digest("hex");
}
export async function koalaUseFileVisible(
  workspace: KoalaUseFileWorkspace,
  stored: string,
  origin: KoalaUseOrigin | null,
) {
  return !(await koalaUseHiddenFiles(workspace, [stored], origin)).has(stored);
}

/** One origin query for the whole listing, including attachment visibility and tombstones. */
export async function koalaUseHiddenFiles(
  workspace: KoalaUseFileWorkspace,
  paths: string[],
  origin: KoalaUseOrigin | null,
) {
  if (!paths.length || !workspace.prisma || (!workspace.context.runId && !workspace.human))
    return new Set<string>();
  const key = await computerKey(workspace);
  const ids = paths.map((stored) => itemId(key, stored));
  const rows = await koalaUseMetadata(
    workspace.prisma!,
    () => workspace.prisma!.$queryRaw<Array<{ id: string; allowed: boolean }>>`
    SELECT o."itemId" AS id,o."removedAt" IS NULL
      AND (NOT o."chatScoped" OR (${origin?.personal ?? workspace.human === true}
        AND o."sourceThreadId" IN (SELECT koala_use_full_threads(${workspace.context.userId}))))
      AND (o."sourceArtifactId" IS NULL OR EXISTS (
        SELECT 1 FROM artifacts a WHERE a.id=o."sourceArtifactId"
          AND a.id NOT IN (SELECT koala_use_hidden_items('artifact',${workspace.context.spaceId},${workspace.context.userId},${origin?.personal ?? workspace.human === true}))
      )) AS allowed
    FROM koala_use_origins o WHERE o.kind='file' AND o."itemId"=ANY(${ids}::text[]) AND o."spaceId"=${workspace.context.spaceId}`,
  );
  const denied = new Set(rows.filter((row) => row.allowed !== true).map((row) => row.id));
  return new Set(paths.filter((_stored, index) => denied.has(ids[index]!)));
}

export async function koalaUseFileRemoved(workspace: KoalaUseFileWorkspace, stored: string) {
  if (!workspace.prisma) return false;
  const key = await computerKey(workspace);
  const [row] = await koalaUseMetadata(
    workspace.prisma!,
    () => workspace.prisma!.$queryRaw<Array<{ removed: boolean }>>`
    SELECT "removedAt" IS NOT NULL AS removed FROM koala_use_origins
    WHERE kind='file' AND "itemId"=${itemId(key, stored)} AND "spaceId"=${workspace.context.spaceId}`,
  );
  return row?.removed === true;
}

/** Model paths are relative to this chat; common/ explicitly names the agent's common home. */
export async function koalaUseFilePath(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  requested: string,
  write = false,
  recreateRemoved = false,
) {
  if (!workspace.prisma || !workspace.context.runId)
    return {
      stored: resolveBotWorkspacePath(workspace.computerMode, workspace.botId, requested),
      origin: null,
      privateRoot: null,
      common: true,
      removed: false,
    };
  const current = await scope(workspace, write);
  // Preserve the original home/absolute/backslash aliases before checking reserved folders.
  const clean = normalizeRequested(workspace, requested);
  const explicitCommon = clean === "common" || clean.startsWith("common/");
  const explicitChat = clean === "chat" || clean.startsWith("chat/");
  if (explicitChat && !current.privateRoot) throw new Error(KOALA_USE_FILE_NOT_FOUND);
  const relative = explicitCommon ? clean.slice(7) : explicitChat ? clean.slice(5) : clean;
  const stored =
    current.privateRoot && (explicitChat || (current.origin?.chatScoped && !explicitCommon))
      ? path.posix.join(current.privateRoot, relative)
      : normalizeWorkspacePath(
          resolveBotWorkspacePath(
            workspace.computerMode,
            workspace.botId,
            explicitCommon || explicitChat ? relative : requested,
          ),
        );
  const [canonical] = await koalaUseResolvePaths(sandbox, workspace, [stored]);
  if (!allowedCanonical(canonical ?? null, current.privateRoot))
    throw new Error(KOALA_USE_FILE_NOT_FOUND);
  const common = !current.privateRoot || !within(canonical!, current.privateRoot);
  // A symlink cannot turn an ordinary private write into a common publication.
  if (write && current.origin?.chatScoped && (common || explicitCommon)) {
    const id = itemId(await computerKey(workspace), canonical!);
    const version = await currentVersion(sandbox, workspace, canonical!);
    if (!koalaUseEditApproved(workspace.context.runId!, "file", id, version))
      throw new Error("This publication needs the person's approval. Nothing changed.");
  }
  const removed = recreateRemoved && !common && (await koalaUseFileRemoved(workspace, canonical!));
  if (!removed && !(await koalaUseFileVisible(workspace, canonical!, current.origin)))
    throw new Error(KOALA_USE_FILE_NOT_FOUND);
  return {
    stored: canonical!,
    origin: current.origin,
    privateRoot: current.privateRoot,
    common,
    removed,
  };
}

async function currentVersion(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  stored: string,
) {
  try {
    const bytes = await sandbox.readFile(await workspace.computer(), stored, workspace.context, {
      maxBytes: 100_000_000,
    });
    return createHash("sha256").update(bytes).digest("hex");
  } catch (error) {
    // Certify absence with a successful directory listing, never with a provider error string.
    // A missing parent is enough; an existing but unreadable file or directory is not.
    let candidate = stored;
    for (;;) {
      const parent = path.posix.dirname(candidate);
      try {
        const entries = await sandbox.listFiles(
          await workspace.computer(),
          parent,
          workspace.context,
        );
        if (
          !entries.some(
            (entry) => path.posix.normalize(entry.path) === path.posix.normalize(candidate),
          )
        )
          return "absent";
        throw error;
      } catch (listingError) {
        if (listingError === error || candidate === "." || parent === candidate) throw error;
      }
      candidate = parent;
    }
  }
}
export async function koalaUseFileChange(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  requested: string,
) {
  const target = await koalaUseFilePath(sandbox, workspace, requested, false, true);
  const id = itemId(await computerKey(workspace), target.stored);
  const version = target.removed
    ? "absent"
    : await currentVersion(sandbox, workspace, target.stored);
  const audience = await koalaUseEditAudience(workspace.prisma!, workspace.context, {
    kind: "file",
    id,
    botIds: [workspace.botId],
  });
  return {
    target,
    id,
    version,
    audience,
    requiresConsent:
      target.origin?.chatScoped &&
      (target.common || (version !== "absent" && audience.requiresConsent)),
  };
}

export async function koalaUseReadFile(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  requested: string,
  options?: { maxBytes?: number },
) {
  const target = await koalaUseFilePath(sandbox, workspace, requested);
  try {
    return await sandbox.readFile(
      await workspace.computer(),
      target.stored,
      workspace.context,
      ...(options ? [options] : []),
    );
  } catch (error) {
    if (
      !workspace.prisma ||
      !workspace.context.runId ||
      (error instanceof Error && error.name === "SandboxFileTooLargeError")
    )
      throw error;
    throw new Error(KOALA_USE_FILE_NOT_FOUND);
  }
}
export async function koalaUseListFiles(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  requested: string,
) {
  let target: Awaited<ReturnType<typeof koalaUseFilePath>>;
  try {
    target = await koalaUseFilePath(sandbox, workspace, requested);
  } catch (error) {
    if (error instanceof Error && error.message === KOALA_USE_FILE_NOT_FOUND) return [];
    throw error;
  }
  let entries: Awaited<ReturnType<SandboxProvider["listFiles"]>>;
  try {
    entries = await sandbox.listFiles(await workspace.computer(), target.stored, workspace.context);
  } catch (error) {
    if (
      error instanceof Error &&
      (("code" in error && error.code === "ENOENT") ||
        /not found|no such file|file read failed: 404\b/i.test(error.message))
    )
      return [];
    throw error;
  }
  if (!workspace.prisma || !workspace.context.runId) return entries;
  const candidates = entries.filter(
    (entry) =>
      !entry.path.split("/").includes(RESERVED) ||
      (target.privateRoot &&
        within(entry.path, target.privateRoot) &&
        entry.path !== target.privateRoot),
  );
  if (!candidates.length) return [];
  const canonical = await koalaUseResolvePaths(
    sandbox,
    workspace,
    candidates.map((entry) => entry.path),
  );
  const filtered = [];
  const hidden = await koalaUseHiddenFiles(
    workspace,
    canonical.filter((value): value is string => value !== null),
    target.origin,
  );
  for (const [index, entry] of candidates.entries()) {
    const resolvedPath = canonical[index] ?? null;
    if (!allowedCanonical(resolvedPath, target.privateRoot) || hidden.has(resolvedPath!)) continue;
    const relative = path.posix.relative(target.stored, entry.path);
    if (relative.startsWith("..")) continue;
    filtered.push({
      ...entry,
      ...(entry.kind === "dir" ? { size: 0 } : {}),
      path: path.posix.join(requested, relative),
    });
  }
  return filtered;
}
export async function koalaUseWriteFile(
  sandbox: SandboxProvider,
  workspace: KoalaUseFileWorkspace,
  requested: string,
  content: Uint8Array,
  sourceArtifactId?: string,
) {
  if (!workspace.prisma || !workspace.context.runId) {
    await sandbox.writeFile(
      await workspace.computer(),
      {
        path: resolveBotWorkspacePath(workspace.computerMode, workspace.botId, requested),
        content,
      },
      workspace.context,
    );
    return;
  }
  // Computer wake, path resolution and content hashing may emit events or wait on remote I/O.
  // None of them may run while a transaction holds the source thread lock.
  const target = await koalaUseFilePath(sandbox, workspace, requested, false, true);
  const key = await computerKey(workspace);
  const id = itemId(key, target.stored);
  await koalaUseFileWriteLease(
    workspace.prisma,
    {
      id,
      spaceId: workspace.context.spaceId,
      botId: workspace.botId,
      threadKey: target.origin?.sourceThreadId,
      generation: target.origin?.fileGeneration,
    },
    async (assertLease) => {
      const approvedVersion = koalaUseEditVersion(workspace.context.runId!, "file", id);
      const change =
        target.origin?.chatScoped || approvedVersion !== undefined
          ? await koalaUseFileChange(sandbox, workspace, requested)
          : null;
      if (change && change.target.stored !== target.stored)
        throw new Error(KOALA_USE_FILE_NOT_FOUND);
      const approved =
        change !== null &&
        koalaUseEditApproved(workspace.context.runId!, "file", id, change.version);
      if (approvedVersion !== undefined && approvedVersion !== change?.version)
        throw new Error("The file changed after the preview. Ask again; nothing changed.");
      if (change?.requiresConsent && !approved && !sourceArtifactId)
        throw new Error("This change needs the person's approval. Nothing changed.");
      const validate = async (tx: Prisma.TransactionClient) => {
        await assertLease(tx);
        const live = await koalaUseOrigin(tx, workspace.context, true);
        if (
          live?.sourceThreadId !== target.origin?.sourceThreadId ||
          (live?.fileGeneration ?? 0) !== (target.origin?.fileGeneration ?? 0)
        )
          throw new Error(KOALA_USE_FILE_NOT_FOUND);
        const source = sourceArtifactId
          ? await koalaUseAttachmentOrigin(tx as PrismaClient, workspace.context, sourceArtifactId)
          : null;
        if (source?.chatScoped && target.common) throw new Error(KOALA_USE_FILE_NOT_FOUND);
        return (
          source ?? (target.common && approved && live ? { ...live, chatScoped: false } : live)
        );
      };
      await workspace.prisma!.$transaction(async (tx) => {
        await validate(tx);
      });
      await sandbox.writeFile(
        await workspace.computer(),
        { path: target.stored, content },
        workspace.context,
      );
      await workspace.prisma!.$transaction(async (tx) => {
        const source = await validate(tx);
        if (target.removed)
          await koalaUseMetadata(
            tx,
            () =>
              tx.$queryRaw`DELETE FROM koala_use_origins WHERE kind='file' AND "itemId"=${id} AND "removedAt" IS NOT NULL`,
          );
        await koalaUseRecordOrigin(tx, "file", id, source);
        await koalaUseMetadata(
          tx,
          () => tx.$queryRaw`UPDATE koala_use_origins SET "fileComputerId"=${key},"filePath"=${target.stored},
        "sourceArtifactId"=COALESCE("sourceArtifactId",${sourceArtifactId ?? null}) WHERE kind='file' AND "itemId"=${id}`,
        );
      });
    },
  );
}

/** File tools have private compartments; shell and desktop apps still share the actual computer. */
export async function koalaUseFileInstructions(db: PrismaClient, context: AdapterContext) {
  const origin = await koalaUseOrigin(db, context);
  return origin?.chatScoped
    ? "File tools use this chat's private folder. Paths must be relative; common/ reads the agent's common files. Publishing with write_file at common/... asks the person first. Other chats' folders are unavailable. Paths returned by attachment tools are ready to use. Shell commands and desktop apps share one computer and have no chat isolation."
    : undefined;
}
