import { ClientError } from "@rakazo/core";
import type { MemoryDatabase } from "./organization-memory.js";
import { spaceMemoryConnection } from "./organization-memory.js";

export class MemoryImportInArkbrainError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "This organization keeps its memory in Arkbrain. Leave memory out of the import.",
      "MEMORY_IMPORT_IN_ARKBRAIN",
      { details: {} },
    );
  }
}

/**
 * Older imports write memory rows straight into Base. While an organization keeps memory in
 * Arkbrain, or is moving it, they are refused instead of writing locally.
 */
export async function assertBaseMemoryImport(
  db: Pick<MemoryDatabase, "$queryRaw">,
  spaceId: string,
) {
  if (await spaceMemoryConnection(db, spaceId)) throw new MemoryImportInArkbrainError();
}
