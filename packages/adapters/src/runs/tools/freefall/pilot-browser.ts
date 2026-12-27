import type { ComputerRef } from "@rakazo/adapter-kit";
import { SandboxRequestRejectedError } from "@rakazo/adapter-kit";
import type { PilotComputer, PilotPageCommand } from "@rakazo/contracts";
import { PilotComputerReplySchema, PilotPageReplySchema } from "@rakazo/contracts";
import { keepPilotBrowser } from "@rakazo/db";
import type { RunContext } from "../../assembly/run-context.js";

/** How long a computer that nobody uses has to go off. */
const OFF_MS = 30_000;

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
 * `person`: it is for the person to have to themselves.
 */
export async function startPilotBrowser(
  ctx: RunContext,
  computer: ComputerRef,
  job: string,
  person?: true,
): Promise<"full" | "off" | undefined> {
  const { sandbox, prisma } = ctx.deps;
  // Before it is asked for: when this server ends in between, the end of the job still finds it.
  if (!(await keepPilotBrowser(prisma, ctx.runId, job))) return "off";
  const start = (says?: true) =>
    sandbox.pageBrowser!(
      computer,
      { command: "freefall_computer", job, ...(says && { says }) },
      ctx.context,
    );
  const { data: reply } = PilotComputerReplySchema.safeParse(
    await start(true)
      // A supervisor of an earlier version does not know the question, and did nothing. It is asked as before.
      .catch((error: unknown) => {
        if (error instanceof SandboxRequestRejectedError) return start();
        throw error;
      })
      .catch((error: unknown) => {
        ctx.context.signal.throwIfAborted();
        return { ok: false, error: "off", cause: error };
      }),
  );
  if (!reply?.ok) return reply?.error ?? "off";
  if (await keepPilotBrowser(prisma, ctx.runId, job, reply.computer, person)) return;
  // A no or a Stop came first, and nobody else knows of this computer. That Stop ended this run's own signal.
  await endPilotBrowser(ctx.deps, computer, reply.computer, job, {
    ...ctx.context,
    signal: AbortSignal.timeout(OFF_MS),
  });
  return "off";
}

/**
 * Turns off the computer of a job, whichever it got, without a word to its pages. It is gone once this returns, and
 * the job never gets another one.
 */
export const dropPilotBrowser = (
  { sandbox }: Pick<RunContext["deps"], "sandbox">,
  computer: ComputerRef,
  job: string,
  context: RunContext["context"],
) => sandbox.pageBrowser!(computer, { command: "freefall_computer", job, off: true }, context);

/** The end of a job, told to its own computer, which goes off with it. */
export async function endPilotBrowser(
  { sandbox }: Pick<RunContext["deps"], "sandbox">,
  computer: ComputerRef,
  browser: PilotComputer,
  job: string,
  context: RunContext["context"],
  wanted: Pick<Extract<PilotPageCommand, { op: "end" }>, "keep" | "files" | "theirs"> = {},
) {
  const { keep, files, theirs } = wanted;
  // Only what the supervisor said it knows: one that refuses the end would leave the computer on.
  const known = (what: string) => browser.knows?.includes(what);
  const more = {
    ...(keep && known("sign-ins") && { keep }),
    ...(files && known("files") && { files }),
    ...(theirs && known("person") && { theirs }),
  };
  const end = (asks: typeof more) =>
    sandbox.pageBrowser!(
      pilotRef(computer, browser),
      { command: "freefall_pilot", op: "end", job, ...asks },
      { ...context, pilotBoot: browser.boot },
    );
  const reply = PilotPageReplySchema.parse(
    await end(more).catch((error: unknown) => {
      // It has given way to an earlier version since then, which refused the question and did nothing.
      if (error instanceof SandboxRequestRejectedError && Object.keys(more).length) return end({});
      throw error;
    }),
  );
  return "ended" in reply ? reply.ended : undefined;
}
