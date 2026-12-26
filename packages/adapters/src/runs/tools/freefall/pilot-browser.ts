import type { ComputerRef } from "@rakazo/adapter-kit";
import type { PilotComputer, PilotPageCommand } from "@rakazo/contracts";
import { PilotComputerReplySchema, PilotPageReplySchema } from "@rakazo/contracts";
import { keepPilotBrowser } from "@rakazo/db";
import type { RunContext } from "../../assembly/run-context.js";

/** Pilot's own computer, reached the way the bot's is. No bot has its name, so no tool of a bot can ask for it. */
export const pilotRef = (computer: ComputerRef, { id, botId }: PilotComputer): ComputerRef => ({
  ...computer,
  id,
  providerRef: id,
  botId,
});

/**
 * Turns on a computer for this job alone, with an empty browser. There is no other way for a job to
 * get a browser: when this one does not start, the job ends, and the bot's is never used instead.
 */
export async function startPilotBrowser(
  ctx: RunContext,
  computer: ComputerRef,
  job: string,
): Promise<"full" | "off" | undefined> {
  const { sandbox, prisma } = ctx.deps;
  const { data: reply } = PilotComputerReplySchema.safeParse(
    await sandbox.pageBrowser!(computer, { command: "freefall_computer" }, ctx.context).catch(
      (error: unknown) => {
        ctx.context.signal.throwIfAborted();
        return { ok: false, error: "off", cause: error };
      },
    ),
  );
  if (!reply?.ok) return reply?.error ?? "off";
  if (await keepPilotBrowser(prisma, ctx.runId, job, reply.computer)) return;
  // A no or a Stop came first, and nobody else knows of this computer.
  await endPilotBrowser(ctx.deps, computer, reply.computer, job, ctx.context);
  return "off";
}

/** The end of a job, told to its own computer, which goes off with it. */
export async function endPilotBrowser(
  { sandbox }: Pick<RunContext["deps"], "sandbox">,
  computer: ComputerRef,
  browser: PilotComputer,
  job: string,
  context: RunContext["context"],
  wanted: Pick<Extract<PilotPageCommand, { op: "end" }>, "keep" | "files"> = {},
) {
  const reply = PilotPageReplySchema.parse(
    await sandbox.pageBrowser!(
      pilotRef(computer, browser),
      { command: "freefall_pilot", op: "end", job, ...wanted },
      { ...context, pilotBoot: browser.boot },
    ),
  );
  return "ended" in reply ? reply.ended : undefined;
}
