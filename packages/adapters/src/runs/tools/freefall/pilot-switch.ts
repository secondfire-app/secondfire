import type { SandboxProvider } from "@rakazo/adapter-kit";
import type { PilotStop, SecondfirePilot } from "@rakazo/contracts";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { readPilot, runAsSystem, turnPilotOff, turnPilotOn } from "@rakazo/db";
import { cancelThreadRuns, finishThreadStop } from "../../lifecycle/thread-stop.js";

type Deps = {
  prisma: PrismaClient;
  sandbox: SandboxProvider;
  events: Pick<ThreadEvents, "notify" | "publishSpaceChange">;
};

/**
 * Turns Pilot on or off for a bot. Off stops the bot's Pilot work, whoever started it: the runs
 * stop in the same transaction that saves the choice, then their computer is turned off as Stop
 * does, and each chat says what happened. If this process ends in between, the next work on the
 * computer turns it off first.
 */
export async function switchPilot(
  deps: Deps,
  actor: { spaceId: string; userId: string },
  botId: string,
  on: boolean,
): Promise<SecondfirePilot & { stop?: PilotStop }> {
  const { spaceId } = actor;
  if (on) {
    await turnPilotOn(deps.prisma, actor, botId);
    await deps.events.publishSpaceChange?.(spaceId, "runs");
    return readPilot(deps.prisma, actor, botId);
  }
  const work = await turnPilotOff(deps.prisma, actor, botId, async (tx, runs) => {
    const noted = new Set<string>();
    const stops = [];
    for (const { id: runId, threadId, userId } of runs) {
      const note = noted.has(threadId) ? undefined : { botId };
      noted.add(threadId);
      const target = { kind: "bot", botId, threadId } as const;
      const stop = await cancelThreadRuns(actor, target, note, { runId })(tx);
      stops.push({ threadId, userId, stop });
    }
    return stops;
  });
  await deps.events.publishSpaceChange?.(spaceId, "runs");
  const outcomes = await Promise.all(
    work.map(({ threadId, userId, stop }) =>
      runAsSystem("stop a bot's Pilot work as Pilot is turned off", () =>
        finishThreadStop(deps, { spaceId, userId }, { threadId }, stop),
      ),
    ),
  );
  const answered = outcomes.flatMap((outcome) =>
    outcome && outcome.state !== "nothing" ? [outcome] : [],
  );
  return {
    ...(await readPilot(deps.prisma, actor, botId)),
    ...(answered.length && {
      stop: {
        state: answered.some(({ state }) => state === "unconfirmed") ? "unconfirmed" : "stopped",
        commandStarted: answered.some(({ commandStarted }) => commandStarted),
      },
    }),
  };
}
