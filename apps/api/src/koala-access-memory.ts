import { ORPCError } from "@orpc/server";
import type { Actor, MemorySheet } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import type { MemoryFiles } from "./memory-files.js";

/** Historical associations survive renames and deletion; ambiguous folders require every grant. */
async function deniedFolders(db: PrismaClient, actor: Actor): Promise<Set<string>> {
  return runAsSystem(
    "resolve memory folder permissions without revealing hidden agent names",
    async () => {
      const rows = await db.$queryRaw<Array<{ folder: string }>>`
        SELECT DISTINCT folder FROM koala_access_memory_folders
        WHERE "spaceId"=${actor.spaceId}
          AND NOT koala_can_see_memory_folder("spaceId",folder,${actor.userId})`;
      return new Set(rows.map((row) => row.folder));
    },
  );
}

function folder(path: string) {
  return (
    path
      .replace(/^(\.\/|\/)+/, "")
      .split("/")
      .filter(Boolean)[0]
      ?.normalize("NFC")
      .toLowerCase() ?? ""
  );
}
function permitted(path: string, denied: Set<string>) {
  return !denied.has(folder(path));
}
function assertPath(path: string, denied: Set<string>) {
  if (!permitted(path, denied))
    throw new ORPCError("NOT_FOUND", { message: "Memoria non trovata." });
}
function visibleLinks<T extends MemorySheet>(sheet: T, denied: Set<string>): T {
  return { ...sheet, links: sheet.links.filter((link) => permitted(link, denied)) };
}

export async function koalaRequireMemoryPath(db: PrismaClient, actor: Actor, path: string) {
  assertPath(path, await deniedFolders(db, actor));
}

export async function koalaVisibleMemoryReceipts<T extends { id: string }>(
  db: PrismaClient,
  actor: Actor,
  rows: T[],
): Promise<T[]> {
  if (!rows.length) return [];
  const allowed = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM koala_memory_receipts WHERE "spaceId"=${actor.spaceId} AND id=ANY(${rows.map((row) => row.id)}::text[])
      AND koala_can_see_memory_receipt("spaceId","botId",path,${actor.userId})`;
  const ids = new Set(allowed.map((row) => row.id));
  return rows.filter((row) => ids.has(row.id));
}

/** Checks before filesystem I/O and filters the exact metadata used by the memory map. */
export function koalaMemoryFiles(db: PrismaClient, actor: Actor, store: MemoryFiles) {
  return {
    async list(query?: string) {
      const denied = await deniedFolders(db, actor);
      const result = await store.list(query);
      return {
        ...result,
        sheets: result.sheets
          .filter((sheet) => permitted(sheet.path, denied))
          .map((sheet) => visibleLinks(sheet, denied)),
      };
    },
    async read(path: string) {
      const denied = await deniedFolders(db, actor);
      assertPath(path, denied);
      return visibleLinks(await store.read(path), denied);
    },
    async write(input: Parameters<MemoryFiles["write"]>[0]) {
      const denied = await deniedFolders(db, actor);
      assertPath(input.path, denied);
      return visibleLinks(await store.write(input), denied);
    },
  };
}
