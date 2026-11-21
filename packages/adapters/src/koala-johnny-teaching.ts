import { koalaJohnnyWrote, koalaRunDataLevel } from "@rakazo/db";
import type { RunContext } from "./runs/assembly/run-context.js";

/**
 * Koala fork, Johnny (20/11/2026), decision of the owner: the agent learns by itself from
 * Johnny's answers. In a turn a message of Johnny started, what Johnny teaches (instructions,
 * explanations, rules about the product) goes straight into the agent's own memory, marked as
 * taught by Johnny with its date; the owner can remove it from the agent's memory like any other
 * line. A confirmation stays only when outside content (email, web, uploaded documents, tool
 * results) or client data entered the turn, and then the agent's owner gives it, never Johnny
 * (koala_johnny_turn_owner, migration 29990125040000).
 */
const AGENT_MEMORY_WRITES: ReadonlySet<string> = new Set(["remember", "save_memory"]);

type TeachingContext = Pick<RunContext, "deps" | "run" | "runId" | "state" | "trust">;

const johnnyTurns = new WeakMap<object, Promise<boolean>>();

/**
 * A turn its person started with a message of Johnny: Johnny's own words. Never one while the
 * installation has Johnny off (unione 20/11/2026). The answer is kept per turn state; a context
 * without one (a tool called outside a turn) asks again instead of failing the memory write.
 */
export function koalaJohnnyTurn(ctx: TeachingContext): Promise<boolean> {
  if (ctx.deps.koalaJohnnyEnabled !== true) return Promise.resolve(false);
  const state: object | undefined =
    typeof ctx.state === "object" && ctx.state !== null ? ctx.state : undefined;
  const known = state ? johnnyTurns.get(state) : undefined;
  if (known) return known;
  const found = (async () => {
    const sourceMessageId = ctx.run.sourceMessageId;
    if (!sourceMessageId) return false;
    const source = await ctx.deps.prisma.message.findUnique({
      where: { id: sourceMessageId },
      select: { authorUserId: true, role: true },
    });
    if (source?.role !== "user" || source.authorUserId !== ctx.run.userId) return false;
    return koalaJohnnyWrote(ctx.deps.prisma, sourceMessageId);
  })().catch(() => false);
  if (state) johnnyTurns.set(state, found);
  return found;
}

/** Client data in the turn: a practice it works on, or a Riservato level of what it reached. */
async function koalaTurnHasClientData(ctx: TeachingContext): Promise<boolean> {
  const practices = await ctx.deps.prisma.$queryRaw<Array<{ practiceId: string }>>`
    SELECT p AS "practiceId" FROM koala_run_practices(${ctx.runId}) p LIMIT 1`;
  if (practices.length) return true;
  return (await koalaRunDataLevel(ctx.deps.prisma, ctx.runId)) === "riservato";
}

/** Whether this memory write saves what Johnny taught without asking anyone. */
export async function koalaJohnnyTeaches(ctx: TeachingContext, name: string): Promise<boolean> {
  if (!AGENT_MEMORY_WRITES.has(name)) return false;
  if (!(await koalaJohnnyTurn(ctx))) return false;
  if (ctx.state?.koalaOutsideThisTurn || (await ctx.trust.receivedOutsideMessage())) return false;
  return !(await koalaTurnHasClientData(ctx).catch(() => true));
}

/** The words a memory Johnny taught carries: who taught it and when. */
export function koalaJohnnyTaughtNote(now: Date = new Date()): string {
  const date = new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Rome",
  }).format(now);
  return `(insegnato da Johnny il ${date})`;
}

/** The content to save: marked as taught by Johnny in a turn of Johnny, else as it was. */
export async function koalaJohnnyTaughtContent(
  ctx: TeachingContext,
  name: string,
  content: string,
): Promise<string> {
  if (!content.trim() || !(await koalaJohnnyTurn(ctx))) return content;
  if (!AGENT_MEMORY_WRITES.has(name)) return content;
  return `${content.trimEnd()} ${koalaJohnnyTaughtNote()}`;
}
