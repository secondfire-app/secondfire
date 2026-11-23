import type {
  KoalaMemoryActor,
  KoalaMemorySheetInfo,
  KoalaMemorySheetSource,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { koalaMemoryFiles } from "./koala-access-memory.js";
import { MemoryFiles } from "./memory-files.js";

/**
 * Koala fork, memoria: ricerca unica. The sheets of the «Memoria» page as the index and the
 * search need them. The files are read only here, in the API, where their folder is.
 */

/** Every sheet with its text, for the index sweep (the system's read, like the page's own list). */
export async function koalaMemorySheetSources(
  directory: string,
): Promise<KoalaMemorySheetSource[]> {
  const files = new MemoryFiles(directory);
  const sources: KoalaMemorySheetSource[] = [];
  for (const sheet of (await files.list()).sheets) {
    const document = await files.read(sheet.path);
    sources.push({
      path: sheet.path,
      title: document.title,
      description: document.description,
      body: document.body,
      // The moment of the last write: it changes when the file changes, and says nothing of it.
      version: document.updatedAt,
      updatedAt: new Date(document.updatedAt),
    });
  }
  return sources;
}

/** The sheets a person may read, by the sheets' own rule (koalaMemoryFiles), with who and when. */
export function koalaMemorySheetsPermitted(prisma: PrismaClient, directory: string) {
  return async (actor: KoalaMemoryActor): Promise<Map<string, KoalaMemorySheetInfo>> => {
    const store = koalaMemoryFiles(prisma, actor as Actor, new MemoryFiles(directory));
    return new Map(
      (await store.list()).sheets.map((sheet) => [
        sheet.path,
        {
          title: sheet.title,
          saidBy: sheet.saidBy,
          saidAt: sheet.saidAt,
          updatedAt: sheet.updatedAt,
        },
      ]),
    );
  };
}
