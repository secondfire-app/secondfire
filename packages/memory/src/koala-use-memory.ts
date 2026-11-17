import type { MemoryReadRequest } from "@rakazo/adapter-kit";
import type { KoalaUseContext, PrismaClient } from "@rakazo/db";
import { koalaUseHiddenItems, koalaUseMemoryPath, koalaUseOrigin } from "@rakazo/db";

/** Worker reads bypass RLS, so apply the same origin rule explicitly before loading content. */
export async function koalaUseMemoryRead(
  db: PrismaClient,
  context: KoalaUseContext,
  request?: MemoryReadRequest,
) {
  // Screen requests already run as the tenant. Only workers have a system database context.
  if (!context.runId) return request?.path ? { path: request.path } : {};
  const origin = request?.path ? await koalaUseOrigin(db, context) : null;
  return {
    AND: [{ id: { notIn: await koalaUseHiddenItems(db, "memory", context) } }],
    ...(request?.path ? { path: koalaUseMemoryPath(request.path, origin) } : {}),
  };
}
