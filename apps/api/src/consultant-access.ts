import { ORPCError } from "@orpc/server";
import type { PrismaClient } from "@rakazo/db";
import { isConsultantAccount } from "@rakazo/db";

/** Koala fork: explicit permissions; new upstream or fork procedures are closed automatically. */
export const CONSULTANT_RPC_PATHS = new Set([
  "consultant/status",
  "consultant/profile",
  "consultant/companies",
  "consultant/documents",
  "consultant/document",
  "consultant/comments",
  "consultant/comment",
  "consultant/removeComment",
  "consultant/markRead",
  "consultant/previewInvite",
  "consultant/acceptInvite",
]);
export function consultantRpcAllowed(path: readonly string[]): boolean {
  return CONSULTANT_RPC_PATHS.has(path.join("/"));
}
export function consultantHttpAllowed(method: string, path: string): boolean {
  return (
    (method === "GET" &&
      ["/api/auth/get-session", "/api/v1/assets/page-runtime.js"].includes(path)) ||
    (method === "POST" &&
      [
        "/api/auth/sign-out",
        "/api/auth/change-password",
        "/api/auth/revoke-other-sessions",
      ].includes(path))
  );
}
export async function guardConsultantRpc(
  prisma: PrismaClient,
  userId: string | undefined,
  path: readonly string[],
) {
  if (userId && !consultantRpcAllowed(path) && (await isConsultantAccount(prisma, userId)))
    throw new ORPCError("FORBIDDEN", { message: "Non permesso" });
}
