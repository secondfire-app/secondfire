import { ORPCError } from "@orpc/server";
import type { PrismaClient } from "@rakazo/db";
import { isConsultantAccount } from "@rakazo/db";

/** Koala fork, chat di pratica (20/11/2026): what a consultant may do in the chat of a practice. */
export const KOALA_PRACTICE_CHAT_CONSULTANT_PATHS = [
  "practiceChat/list",
  "practiceChat/messages",
  "practiceChat/send",
  "practiceChat/documents",
  "practiceChat/upload",
  "practiceChat/download",
  "practiceChat/requests",
  "practiceChat/openRequest",
  "practiceChat/setRequest",
  "practiceChat/activity",
  "practiceChat/model",
  "practiceChat/connectModel",
  "practiceChat/beginOAuth",
  "practiceChat/submitOAuthCode",
  "practiceChat/completeOAuth",
  "practiceChat/finishOAuth",
  "practiceChat/cancelOAuth",
] as const;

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
  // Koala fork, chat di pratica: each one checks the practice in the database before reading.
  ...KOALA_PRACTICE_CHAT_CONSULTANT_PATHS,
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
