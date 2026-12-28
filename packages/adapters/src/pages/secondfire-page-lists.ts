import { pageCollectionBindings } from "@secondfire/page-kit/compile";
import { pilotWorkspaceInsider } from "@secondfire/secondfire/data-levels";
import type { RunContext } from "../runs/assembly/run-context.js";
import { collectionActorOf } from "../runs/tools/run-tools-collections.js";

/** A guest's bot cannot connect a page to lists, as the guest cannot open them. */
export async function guestPageListProblem(
  ctx: RunContext,
  source: string,
): Promise<string | undefined> {
  if (Object.keys(pageCollectionBindings(source)).length === 0) return undefined;
  const { spaceId, userId } = collectionActorOf(ctx);
  if (await pilotWorkspaceInsider(ctx.deps.prisma, { spaceId, userId })) return undefined;
  return "Guests can't connect a page to lists, so leave page-sources out.";
}
