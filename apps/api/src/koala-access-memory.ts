import { ORPCError } from "@orpc/server";
import type { Actor, MemorySheet } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { koalaBotAccessMap, runAsSystem } from "@rakazo/db";
import type { MemoryFiles } from "./memory-files.js";

/** Existing filesystem memory identifies an agent by its first folder, not by botId. */
async function deniedFolders(db: PrismaClient, actor: Actor): Promise<Set<string>> {
  return runAsSystem(
    "resolve memory folder permissions without revealing hidden agent names",
    async () => {
      const bots = await db.bot.findMany({
        where: { spaceId: actor.spaceId },
        select: { id: true, name: true },
      });
      const access = await koalaBotAccessMap(
        db,
        actor,
        bots.map((bot) => bot.id),
      );
      // Duplicate names are ambiguous: any denied agent keeps that folder closed.
      return new Set(
        bots
          .filter((bot) => !access.get(bot.id)?.boundaries.memory)
          .map((bot) => bot.name.normalize("NFC").toLowerCase()),
      );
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
