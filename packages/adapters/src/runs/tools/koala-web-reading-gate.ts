import { koalaReadAllSitesAllows, koalaUrlCarriesData } from "@rakazo/core";
import type { RunContext } from "../assembly/run-context.js";
import { isRunTainted } from "../assembly/run-context.js";

/**
 * Koala fork, «Consenti sempre la lettura dei siti web» (21/11/2026). outboundSiteGate calls a
 * site the run was not given "new". With the space setting on, a plain read (web_fetch: GET, no
 * body) of such a site goes through, unless outside content entered the turn and the address
 * carries data: then it stays "new" and asks once, for that site, as it did before. paid_request,
 * writes and connectors never pass through here.
 */
export async function koalaWebReadingSiteGate(
  ctx: RunContext,
  input: { name: string; url: string; site: string; siteGate: "allow" | "new" },
): Promise<"allow" | "new"> {
  const readOnlyFetch = input.name === "web_fetch";
  if (input.siteGate === "allow" || !readOnlyFetch) return input.siteGate;
  if (!(await ctx.trust.loadKoalaReadAllSites())) return "new";
  const tainted = await isRunTainted(ctx);
  const carriesData =
    tainted &&
    koalaUrlCarriesData({
      url: input.url,
      site: input.site,
      chatText: await ctx.trust.loadKoalaChatText(),
    });
  return koalaReadAllSitesAllows({ readOnlyFetch, tainted, carriesData }) ? "allow" : "new";
}
