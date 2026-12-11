import { z } from "zod";
import { computerControlEndpoint, controlDesktop } from "./computer-control.js";
import { screenPorts } from "./computer-spec.js";
import { applyContainerActions, runContainerCommand } from "./exec.js";
import { managedContainer } from "./identity.js";
import {
  computerScreenBoots,
  computerScreens,
  ensureManagedScreen,
  withComputerScreenLock,
} from "./screens.js";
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

export async function runTeachingDesktopActions(
  id: string,
  headers: { botId?: string; spaceId?: string; screenId?: string; screenLeaseId?: string },
  request: {
    actions: Array<z.infer<typeof computerActionSchema>>;
    userControlLeaseId?: string;
    windowTitle?: boolean;
  },
) {
  const { botId, spaceId, screenId, screenLeaseId } = headers;
  if (request.windowTitle) {
    if (request.actions.length) throw new Error("Window title requests cannot include actions");
    return withComputerScreenLock(id, async () => {
      const { container, info } = await managedContainer(id, botId, spaceId);
      const slot = computerScreens.get(id)?.get(screenId || botId || id);
      const layout =
        info.State.Running &&
        readyOnBoot(slot, info.State.StartedAt, computerScreenBoots.get(id)) &&
        (!screenLeaseId || slot.leaseId === screenLeaseId)
          ? screenPorts(slot.index)
          : (await ensureManagedScreen(id, container, botId, screenId, screenLeaseId)).layout;
      const result = await runContainerCommand(container, [
        "env",
        `DISPLAY=${layout.display}`,
        "xdotool",
        "getactivewindow",
        "getwindowname",
      ]);
      return { completed: 0, windowTitle: result.code === 0 ? result.stdout.trim() || null : null };
    });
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
