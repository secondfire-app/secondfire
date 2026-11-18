import { FLEET_TOOL_NAMES } from "@rakazo/contracts";
import type { KoalaAccessScope, PrismaClient } from "@rakazo/db";
import { koalaCompanyRole } from "@rakazo/db";
import { refusal } from "./runs/turn/tool-refusal.js";

export const KOALA_COMPANY_MANAGEMENT_TOOLS: ReadonlySet<string> = new Set([
  ...FLEET_TOOL_NAMES,
  "create_space",
  "spawn_bot",
  "update_bot",
  "archive_bot",
  "connect_agent",
  "respond_agent_connection",
]);

export async function koalaCompanyDisabledTools(db: PrismaClient, scope: KoalaAccessScope) {
  const role = await koalaCompanyRole(db, scope);
  return role === "owner" || role === "companyAdmin" ? [] : [...KOALA_COMPANY_MANAGEMENT_TOOLS];
}

/** Called again at dispatch: revocation after tool selection takes effect immediately. */
export async function koalaCompanyToolRefusal(
  db: PrismaClient,
  scope: KoalaAccessScope,
  name: string,
) {
  if (!KOALA_COMPANY_MANAGEMENT_TOOLS.has(name)) return null;
  const role = await koalaCompanyRole(db, scope);
  return role === "owner" || role === "companyAdmin"
    ? null
    : refusal(
        "koala_company_role",
        "Only the owner and company administrators can manage agents. Prepare a proposal for them instead.",
      );
}
