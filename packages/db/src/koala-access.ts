import type { KoalaEffectiveAccess } from "@rakazo/contracts";
import {
  KOALA_HIDDEN_ACCESS,
  KoalaCompanyRoleSchema,
  KoalaEffectiveAccessSchema,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { IsolationError } from "./database/scope.js";

export type KoalaAccessScope = { spaceId: string; userId: string };
type Db = Pick<PrismaClient, "$queryRaw">;

/** The central SQL function is also used by RLS. Do not duplicate its precedence in JS. */
export async function koalaAccessForBot(
  db: Db,
  scope: KoalaAccessScope,
  botId: string,
): Promise<KoalaEffectiveAccess> {
  const [row] = await db.$queryRaw<Array<{ access: unknown }>>`
    SELECT koala_effective_bot_access(b.id,${scope.userId}) AS access
    FROM bots b WHERE b.id=${botId} AND b."spaceId"=${scope.spaceId}`;
  return row ? KoalaEffectiveAccessSchema.parse(row.access) : KOALA_HIDDEN_ACCESS;
}

export async function requireKoalaBotAccess(
  db: Db,
  scope: KoalaAccessScope,
  botId: string,
  facet?: "instructions" | "memory" | "activity" | "computer" | "full",
): Promise<KoalaEffectiveAccess> {
  const access = await koalaAccessForBot(db, scope, botId);
  if (access.level === "hidden") throw new IsolationError();
  if (facet && !(facet === "full" ? access.level === "full" : access.boundaries[facet])) {
    throw new ClientError("FORBIDDEN", "Your access does not include this part of the agent");
  }
  return access;
}

export async function koalaCompanyRole(db: Db, scope: KoalaAccessScope) {
  const [row] = await db.$queryRaw<Array<{ role: unknown }>>`
    SELECT koala_company_role(${scope.spaceId},${scope.userId}) AS role`;
  return row?.role == null ? null : KoalaCompanyRoleSchema.parse(row.role);
}

export async function requireKoalaCompanyManager(db: Db, scope: KoalaAccessScope): Promise<void> {
  if (!(await koalaCompanyMayManage(db, scope))) {
    throw new ClientError(
      "FORBIDDEN",
      "Only the owner and company administrators can manage agents",
    );
  }
}

export async function koalaCompanyMayManage(db: Db, scope: KoalaAccessScope): Promise<boolean> {
  const role = await koalaCompanyRole(db, scope);
  return role === "owner" || role === "companyAdmin";
}
