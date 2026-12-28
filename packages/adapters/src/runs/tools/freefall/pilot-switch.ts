import type { SandboxProvider } from "@secondfire/adapter-kit";
import type { PilotStop, SecondfirePilot } from "@secondfire/contracts";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import { endPilot, guestPilotBots, runAsSystem, turnPilotOff, turnPilotOn } from "@secondfire/db";
import { cancelThreadRuns, finishThreadStop } from "../../lifecycle/thread-stop.js";
import type { ReceiverDeps } from "./pilot-receivers.js";
import { pilotReceivers, readPilotSetting } from "./pilot-receivers.js";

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
  deps: Deps & ReceiverDeps,
  actor: { spaceId: string; userId: string },
  { botId, on, receivers = [] }: { botId: string; on: boolean; receivers?: string[] },
): Promise<SecondfirePilot & { stop?: PilotStop }> {
  const { spaceId } = actor;
  if (on) {
    const found = () => pilotReceivers(deps, actor, botId);
    await turnPilotOn(deps.prisma, actor, botId, found, receivers);
    await deps.events.publishSpaceChange?.(spaceId, "runs");
    return readPilotSetting(deps, actor, botId);
  }
  const work = await turnPilotOff(deps.prisma, actor, botId, stopWork(spaceId, botId));
  const outcomes = await finishWork(deps, spaceId, work);
  const answered = outcomes.flatMap((outcome) =>
    outcome && outcome.state !== "nothing" ? [outcome] : [],
  );
  return {
    ...(await readPilotSetting(deps, actor, botId)),
    ...(answered.length && {
      stop: {
        state: answered.some(({ state }) => state === "unconfirmed") ? "unconfirmed" : "stopped",
        commandStarted: answered.some(({ commandStarted }) => commandStarted),
      },
    }),
  };
}

/** Stops the Pilot work of someone who became a guest: guests have no Pilot on their bots. */
export async function stopGuestPilot(
  deps: Deps,
  guest: { organizationId: string; memberUserId: string },
) {
  await runAsSystem("stop a guest's Pilot work", async () => {
    for (const bot of await guestPilotBots(deps.prisma, guest)) {
      const { spaceId, botId } = bot;
      const work = await endPilot(deps.prisma, bot, stopWork(spaceId, botId));
      await finishWork(deps, spaceId, work);
    }
  });
}

/** In the transaction that turns Pilot off: the bot's work stops chat by chat, helpers included. */
function stopWork(spaceId: string, botId: string) {
  return async (...[tx, runs]: Parameters<Parameters<typeof endPilot>[2]>) => {
    const stops = [];
    for (const threadId of new Set(runs.map((run) => run.threadId))) {
      const work = runs.filter((run) => run.threadId === threadId);
      const target = { kind: "bot", botId, threadId } as const;
      const scope = { botId, runIds: work.map((run) => run.id) };
      const stop = await cancelThreadRuns({ spaceId }, target, { botId }, scope)(tx);
      stops.push({ threadId, userId: work[0]!.userId, stop });
    }
    return stops;
  };
}

/** Once saved: turns the computers off and settles what each chat shows. */
async function finishWork(
  deps: Deps,
  spaceId: string,
  work: Awaited<ReturnType<ReturnType<typeof stopWork>>>,
) {
  await deps.events.publishSpaceChange?.(spaceId, "runs");
  return Promise.all(
    work.map(({ threadId, userId, stop }) =>
      runAsSystem("stop a bot's Pilot work as Pilot is turned off", () =>
        finishThreadStop(deps, { spaceId, userId }, { threadId }, stop),
      ),
    ),
  );
}
