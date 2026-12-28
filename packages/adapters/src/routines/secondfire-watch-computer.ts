import type { AdapterContext, ComputerRef, SandboxProvider } from "@secondfire/adapter-kit";
import type { RoutineWatch } from "@secondfire/contracts";
import type { ComputerMode, PrismaClient } from "@secondfire/db";
import { freefallAccess, parseComputerMode } from "@secondfire/db";
import {
  possibleHomePath,
  resolveComputerHomePath,
} from "../computers/screens/secondfire-workspace-home.js";
import { RoutineWatchError } from "./routine-watch-errors.js";

/** The computer's mode. Refuses one kept for Freefall, and a check Pilot does not allow. */
export async function allowedMode(
  prisma: PrismaClient,
  routine: { spaceId: string; userId: string; botId: string },
  computer: { id: string; scope: string },
): Promise<ComputerMode> {
  if (!(await freefallAccess.unassignedComputer(prisma, routine.spaceId, computer.id)))
    throw new RoutineWatchError("This computer is reserved for Freefall.");
  if (!(await freefallAccess.pilotWatchAllowed(prisma, routine)))
    throw new RoutineWatchError("Pilot does not allow this check on the bot's computer.");
  return parseComputerMode(computer.scope);
}

/** The watched paths as they may be once the computer's renamed home is known. */
export function possiblePaths(watch: Pick<RoutineWatch, "paths">, workspace: string): string[] {
  return (watch.paths ?? []).map((path) => possibleHomePath(path, workspace));
}

/**
 * Checks the watched paths at once, before the computer wakes, and returns how to read them on the
 * computer, where the real home is known.
 */
export function watchedPaths(
  watch: Pick<RoutineWatch, "kind" | "paths">,
  workspace: string,
  toPath: (path: string) => string,
) {
  const paths = watch.kind === "files" ? (watch.paths ?? []) : [];
  for (const path of possiblePaths({ paths }, workspace)) toPath(path);
  return (
    sandbox: Pick<SandboxProvider, "execute">,
    computer: ComputerRef,
    context: AdapterContext,
  ): Promise<string[]> =>
    Promise.all(
      paths.map(async (path) =>
        toPath(await resolveComputerHomePath(sandbox, computer, path, context)),
      ),
    );
}
