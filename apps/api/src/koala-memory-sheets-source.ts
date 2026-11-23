import type { KoalaMemorySheetSource } from "@rakazo/adapters";
import { MemoryFiles } from "./memory-files.js";

/**
 * Koala fork, memoria: ricerca unica. The sheets of the «Memoria» page as the index needs
 * them. The files are read only here, in the API, where their folder is, and only by the
 * index sweep: a search reads the index, and the folder rule of the database decides who
 * finds a sheet.
 */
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
      saidBy: document.saidBy,
      // The moment of the last write: it changes when the file changes, and says nothing of it.
      version: document.updatedAt,
      updatedAt: new Date(document.updatedAt),
    });
  }
  return sources;
}
