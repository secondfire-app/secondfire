import { createHash } from "node:crypto";
import path from "node:path";
import type {
  AdapterContext,
  AgentHomeStore,
  ComputerFileEntry,
  ComputerRef,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import type { ComputerMode } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { koalaAccessForBot, koalaText, runAsSystem } from "@rakazo/db";
import {
  displayBotWorkspacePath,
  resolveBotUploadPath,
  resolveBotWorkspacePath,
  WorkspacePathError,
} from "./computers/screens/computer-support.js";
import { koalaUseChatFolder } from "./koala-use-file-folders.js";
import { koalaUseFileWriteLease } from "./koala-use-file-write.js";
import type { KoalaUseFileWorkspace } from "./koala-use-files.js";
import {
  koalaUseFileRemoved,
  koalaUseFileVisible,
  koalaUseHiddenFiles,
  koalaUseResolvePaths,
} from "./koala-use-files.js";

type Chat = {
  id: string;
  title: string;
  writable: boolean;
  generation: number;
  root: string;
  virtual: string;
};
export type KoalaUseFileBrowserEntry = ComputerFileEntry & { name?: string; chatTitle?: string };
export type KoalaUseFileBrowser = {
  prisma: PrismaClient;
  sandbox: SandboxProvider;
  home: AgentHomeStore;
  storedComputerId: string;
  computer: ComputerRef;
  computerMode: ComputerMode;
  running: boolean;
  homeKey: string;
  botId: string;
  context: AdapterContext;
};
const missing = () => new ClientError("NOT_FOUND", "file not found");
function cleanPath(value: string) {
  if (value === "/" || value === ".") return "";
  if (
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value) ||
    value.includes("\\") ||
    value.includes("\0") ||
    value.split("/").includes("..") ||
    value.startsWith("~")
  )
    throw missing();
  return value
    .split("/")
    .filter((part) => part && part !== ".")
    .join("/");
}
function within(value: string, root: string) {
  return value === root || value.startsWith(`${root}/`);
}
async function access(input: KoalaUseFileBrowser) {
  const permission = await koalaAccessForBot(input.prisma, input.context, input.botId);
  if (permission.level === "hidden") throw missing();
  const common = (permission.boundaries as { useFiles?: boolean }).useFiles !== false;
  const rows = await input.prisma.$queryRaw<Array<Omit<Chat, "root" | "virtual">>>`
    SELECT t.id,COALESCE(c.title,'Agent activity') AS title,a.writable,t."historyCompactionGeneration" AS generation
    FROM threads t JOIN koala_chats_access_rows(${input.context.userId}) a ON a.thread_id=t.id
    LEFT JOIN koala_chats c ON c."threadId"=t.id
    WHERE t."spaceId"=${input.context.spaceId} AND t."botId"=${input.botId} AND a.full_history
      AND (SELECT count(*) FROM space_members m WHERE m."spaceId"=t."spaceId")>1`;
  const home = resolveBotWorkspacePath(input.computerMode, input.botId, "");
  const chats = await Promise.all(
    rows.map(async (chat) => ({
      ...chat,
      title: await koalaText(input.prisma, "koala_chats", chat.id, input.context.spaceId).open(
        "title",
        chat.title,
      ),
      root: koalaUseChatFolder(home, chat.id, chat.generation),
      virtual: `@chats/${Buffer.from(chat.id).toString("base64url")}`,
    })),
  );
  return { common, chats };
}
function workspace(input: KoalaUseFileBrowser): KoalaUseFileWorkspace {
  return {
    prisma: input.prisma,
    botId: input.botId,
    computerMode: input.computerMode,
    computer: async () => input.computer,
    context: { ...input.context, storedComputerId: input.storedComputerId },
    human: true,
  };
}
async function resolve(input: KoalaUseFileBrowser, paths: string[]) {
  if (input.running)
    return koalaUseResolvePaths(input.sandbox, workspace(input), paths, { common: true });
  if (!input.home.koalaResolveHomePaths) throw missing();
  return input.home.koalaResolveHomePaths(input.homeKey, paths, input.context);
}
async function authorize(
  input: KoalaUseFileBrowser,
  requested: string,
  write = false,
  preparedScope?: Awaited<ReturnType<typeof access>>,
) {
  const scope = preparedScope ?? (await access(input));
  const clean = cleanPath(requested);
  const virtual = scope.chats.find((chat) => within(clean, chat.virtual));
  if (clean.startsWith("@chats/") && !virtual) throw missing();
  const physical = virtual
    ? path.posix.join(virtual.root, clean.slice(virtual.virtual.length))
    : resolveBotWorkspacePath(input.computerMode, input.botId, clean);
  if (write && !virtual) validateCommonUpload(input, physical);
  const [canonical] = await resolve(input, [physical]);
  if (canonical === null || canonical === undefined) throw missing();
  const chat = scope.chats.find((chat) => within(canonical, chat.root));
  if (canonical.split("/").includes(".koala-use") && !chat) throw missing();
  if (chat ? write && !chat.writable : !scope.common) throw missing();
  if (write && !chat) validateCommonUpload(input, canonical);
  if (
    !(write && chat && (await koalaUseFileRemoved(workspace(input), canonical))) &&
    !(await koalaUseFileVisible(workspace(input), canonical, null))
  )
    throw missing();
  return { canonical, chat, scope, requested: clean };
}
function validateCommonUpload(input: KoalaUseFileBrowser, path: string) {
  try {
    resolveBotUploadPath(input.computerMode, input.botId, path);
  } catch (error) {
    if (error instanceof WorkspacePathError) throw new ClientError("BAD_REQUEST", error.message);
    throw error;
  }
}
function publicPath(input: KoalaUseFileBrowser, stored: string, chats: Chat[], requested: string) {
  const chat = chats.find((chat) => within(stored, chat.root));
  return chat
    ? path.posix.join(chat.virtual, path.posix.relative(chat.root, stored))
    : displayBotWorkspacePath(input.computerMode, input.botId, requested, stored);
}
/** RPC actors are authenticated already; system reads let the explicit filter see denied origins, too. */
export function koalaUseBrowserList(input: KoalaUseFileBrowser, requested: string) {
  return runAsSystem(
    "filter computer browser files for the authenticated full reader",
    async () => {
      const clean = cleanPath(requested);
      const scope = await access(input);
      const root = clean === "" || clean === "@chats";
      const virtual: KoalaUseFileBrowserEntry[] = root
        ? scope.chats.map((chat) => ({
            path: chat.virtual,
            name: chat.title,
            chatTitle: chat.title,
            kind: "dir",
            size: 0,
          }))
        : [];
      if (root && (!scope.common || clean === "@chats")) return virtual;
      const target = await authorize(input, requested, false, scope);
      const entries = await (input.running
        ? input.sandbox.listFiles(input.computer, target.canonical, input.context)
        : input.home.list(input.homeKey, target.canonical, input.context)
      ).catch(() => []);
      const visible: KoalaUseFileBrowserEntry[] = [];
      const candidates = entries.filter(
        (entry) => path.posix.basename(entry.path) !== ".koala-use",
      );
      const canonical = await resolve(
        input,
        candidates.map((entry) => entry.path),
      );
      const hidden = await koalaUseHiddenFiles(
        workspace(input),
        canonical.filter((value): value is string => value !== null),
        null,
      );
      for (const [index, entry] of candidates.entries()) {
        // Physical private compartments are represented only by named, authorized virtual folders.
        const resolved = canonical[index];
        if (resolved === null || resolved === undefined || hidden.has(resolved)) continue;
        try {
          cleanPath(resolved);
        } catch {
          continue;
        }
        const chat = scope.chats.find((chat) => within(resolved, chat.root));
        if (resolved.split("/").includes(".koala-use") && !chat) continue;
        if (!chat && !scope.common) continue;
        visible.push({
          ...entry,
          ...(entry.kind === "dir" ? { size: 0 } : {}),
          path: publicPath(input, resolved, scope.chats, requested),
        });
      }
      return [...visible, ...virtual];
    },
  );
}
export function koalaUseBrowserRead(
  input: KoalaUseFileBrowser,
  requested: string,
  maxBytes: number,
) {
  return runAsSystem("read a computer file for its authenticated full reader", async () => {
    const target = await authorize(input, requested);
    try {
      return input.running
        ? await input.sandbox.readFile(input.computer, target.canonical, input.context, {
            maxBytes,
          })
        : new TextEncoder().encode(
            await input.home.readFile(input.homeKey, target.canonical, input.context, { maxBytes }),
          );
    } catch (error) {
      if (
        error instanceof Error &&
        (("code" in error && error.code === "ENOENT") ||
          /file not found|no such file|file read failed: 404\b/i.test(error.message))
      )
        throw missing();
      // A provider outage remains a server fault. Denied paths never reach the provider.
      throw error;
    }
  });
}
export function koalaUseBrowserWrite(
  input: KoalaUseFileBrowser,
  requested: string,
  content: Uint8Array,
) {
  return runAsSystem(
    "upload a file to the authenticated person's selected common or chat folder",
    async () => {
      const target = await authorize(input, requested, true);
      if (!input.running) throw missing();
      const id = createHash("sha256")
        .update(JSON.stringify([input.storedComputerId, target.canonical]))
        .digest("hex");
      if (!target.chat) {
        await input.sandbox.writeFile(
          input.computer,
          { path: target.canonical, content },
          input.context,
        );
        await input.prisma
          .$queryRaw`INSERT INTO koala_use_origins(kind,"itemId","spaceId","botId","chatScoped","fileComputerId","filePath")
          VALUES ('file',${id},${input.context.spaceId},${input.botId},false,${input.storedComputerId},${target.canonical})
          ON CONFLICT(kind,"itemId") DO NOTHING`;
        return;
      }
      await koalaUseFileWriteLease(
        input.prisma,
        {
          id,
          spaceId: input.context.spaceId,
          botId: input.botId,
          threadKey: target.chat?.id,
          generation: target.chat?.generation,
        },
        async (assertLease) => {
          const validate = async (tx: Prisma.TransactionClient) => {
            await assertLease(tx);
            if (target.chat)
              await tx.$queryRaw`SELECT id FROM threads WHERE id=${target.chat.id} FOR SHARE`;
            const live = await access({ ...input, prisma: tx as PrismaClient });
            if (target.chat) {
              const chat = live.chats.find((chat) => chat.id === target.chat!.id);
              if (!chat?.writable || chat.generation !== target.chat.generation) throw missing();
            } else if (!live.common) throw missing();
          };
          await input.prisma.$transaction(validate);
          await input.sandbox.writeFile(
            input.computer,
            { path: target.canonical, content },
            input.context,
          );
          await input.prisma.$transaction(async (tx) => {
            await validate(tx);
            await tx.$queryRaw`DELETE FROM koala_use_origins WHERE kind='file' AND "itemId"=${id} AND "removedAt" IS NOT NULL`;
            await tx.$queryRaw`INSERT INTO koala_use_origins(kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped","fileComputerId","filePath")
            VALUES ('file',${id},${input.context.spaceId},${input.botId},${target.chat?.id ?? null},NULL,${Boolean(target.chat)},${input.storedComputerId},${target.canonical})
            ON CONFLICT(kind,"itemId") DO NOTHING`;
          });
        },
      );
    },
  );
}
