import { requestDeadline, withAbort } from "@secondfire/core";
import { z } from "zod";
import { computerControlEndpoint, controlDesktop } from "./computer-control.js";
import { screenPorts } from "./computer-spec.js";
import { applyContainerActions, runContainerCommand } from "./exec.js";
import { managedContainer } from "./identity.js";
import { computerScreenBoots, computerScreens, withComputerScreenLock } from "./screens.js";
import type { computerActionSchema, ScreenAssignment } from "./supervisor-logic.js";
import {
  attemptComputerControl,
  browserProfilePathForScreen,
  controlHandlesActions,
} from "./supervisor-logic.js";

export const teachingDesktopActionsSchema = {
  userControlLeaseId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/)
    .optional(),
  windowTitle: z.boolean().optional(),
};

function readyOnBoot(
  slot: ScreenAssignment | undefined,
  startedAt: string,
  registeredBoot: string | undefined,
): slot is ScreenAssignment {
  return Boolean(
    startedAt && startedAt === registeredBoot && slot?.ensuredAt !== undefined && !slot.releasing,
  );
}

export function holdsTeachingScreen(
  slot: ScreenAssignment | undefined,
  controlLeaseId: string,
  startedAt: string,
  registeredBoot: string | undefined,
): slot is ScreenAssignment {
  return (
    readyOnBoot(slot, startedAt, registeredBoot) &&
    slot.controlled === true &&
    slot.controlToken === controlLeaseId
  );
}

type TeachingScreenHeaders = {
  botId?: string;
  spaceId?: string;
  screenId?: string;
  screenLeaseId?: string;
};

async function readTeachingWindowTitle(id: string, headers: TeachingScreenHeaders) {
  const { botId, spaceId, screenId, screenLeaseId } = headers;
  const empty = { completed: 0, windowTitle: null };
  const deadline = requestDeadline(2_000, "Teaching window title timed out.");
  try {
    return await withAbort(
      withComputerScreenLock(id, async () => {
        deadline.signal.throwIfAborted();
        const { container, info } = await withAbort(
          managedContainer(id, botId, spaceId),
          deadline.signal,
        );
        const slot = computerScreens.get(id)?.get(screenId || botId || id);
        if (
          !info.State.Running ||
          !readyOnBoot(slot, info.State.StartedAt, computerScreenBoots.get(id)) ||
          (screenLeaseId && slot.leaseId !== screenLeaseId)
        )
          return empty;

        const { display } = screenPorts(slot.index);
        const result = await withAbort(
          runContainerCommand(
            container,
            ["env", `DISPLAY=${display}`, "xdotool", "getactivewindow", "getwindowname"],
            { signal: deadline.signal },
          ),
          deadline.signal,
        );
        return {
          completed: 0,
          windowTitle: result.code === 0 ? result.stdout.trim() || null : null,
        };
      }),
      deadline.signal,
    );
  } catch (error) {
    if (!deadline.signal.aborted) throw error;
    return empty;
  } finally {
    deadline.dispose();
  }
}

export async function runTeachingDesktopActions(
  id: string,
  headers: TeachingScreenHeaders,
  request: {
    actions: Array<z.infer<typeof computerActionSchema>>;
    userControlLeaseId?: string;
    windowTitle?: boolean;
  },
) {
  const { botId, spaceId, screenId } = headers;
  if (request.windowTitle) {
    if (request.actions.length) throw new Error("Window title requests cannot include actions");
    return readTeachingWindowTitle(id, headers);
  }

  const leaseId = request.userControlLeaseId;
  if (
    !leaseId ||
    request.actions.some(
      ({ kind }) =>
        kind !== "key" && kind !== "pointer" && kind !== "scroll" && kind !== "clipboard",
    )
  )
    throw new Error("Invalid teaching desktop actions");

  return withComputerScreenLock(id, async () => {
    const { container, info } = await managedContainer(id, botId, spaceId);
    const screenKey = screenId || botId || id;
    const slot = computerScreens.get(id)?.get(screenKey);
    if (
      !info.State.Running ||
      !holdsTeachingScreen(slot, leaseId, info.State.StartedAt, computerScreenBoots.get(id))
    ) {
      throw new Error("Teaching screen control expired");
    }

    const layout = screenPorts(slot.index);
    const profile = browserProfilePathForScreen(screenKey);
    const endpoint = computerControlEndpoint(info);
    const attempt = await attemptComputerControl(
      endpoint && controlHandlesActions(info.Config.Labels, request.actions)
        ? () => controlDesktop(endpoint, request.actions, layout.display, profile, false, 0)
        : undefined,
    );
    if (attempt.status === "failed") throw attempt.error;
    if (attempt.status === "ok") return { completed: attempt.value.completed };

    await applyContainerActions(container, request.actions, layout.display, profile);
    return { completed: request.actions.length };
  });
}
