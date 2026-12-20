import { isFreefallEnabled } from "@rakazo/core";
import type { RunContext } from "../assembly/run-context.js";

const externalReads = new Set([
  "web_fetch",
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
  "read_email",
  "read_mac_mail",
  "search_mac_mail",
]);

// Read-only tools need not create an effect. Persist the bit before returning their results,
// so a later approval or worker restart cannot turn the same run back into a local one.
export async function recordFreefallRead(ctx: RunContext, name: string, connector: boolean) {
  if (!isFreefallEnabled() || (!connector && !externalReads.has(name))) return;
  await ctx.deps.prisma.$executeRaw`
    UPDATE runs SET secondfire_external_read = true
    WHERE id = ${ctx.runId} AND NOT secondfire_external_read
  `;
}

export async function freefallHasExternalContent(ctx: RunContext): Promise<boolean> {
  if (await ctx.trust.receivedOutsideMessage()) return true;
  const [run] = await ctx.deps.prisma.$queryRaw<{ external: boolean }[]>`
    SELECT secondfire_external_read AS external FROM runs WHERE id = ${ctx.runId}
  `;
  return run?.external !== false;
}
