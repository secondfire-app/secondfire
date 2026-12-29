import {
  deviceWorkScope,
  homeCallScope,
  meetingCalendarScope,
  nativeCalendarScope,
} from "@secondfire/adapters";
import type { Actor, SpaceChangeKind } from "@secondfire/contracts";
import {
  accountPreferencesChangesScope,
  pageChangesScope,
  vaultChangesScope,
} from "@secondfire/db";
import type { ChangeScopes } from "../routes/notification-resume.js";

type Session = { actor: Actor; nativeSessionId?: string; desktopDevice?: boolean };

/** Exclude member-only topics from the Space stream even when the device did not request them. */
export function separateMemberChanges(
  scopes: ChangeScopes,
  local: Set<SpaceChangeKind>,
  context: Session,
  meetings: boolean,
  homeCalls: boolean,
) {
  const { spaceId, userId } = context.actor;
  scopes.set(spaceId, local);
  const separate = (kind: SpaceChangeKind, scope?: string) => {
    local.delete(kind);
    if (scope) scopes.set(scope, new Set([kind]));
  };
  separate("integrationInventory");
  separate("homeCalls", homeCalls ? homeCallScope(spaceId, userId) : undefined);
  separate("pages", pageChangesScope(userId));
  separate("meetingCalendar", meetings ? meetingCalendarScope(spaceId, userId) : undefined);
  separate(
    "nativeCalendar",
    context.nativeSessionId
      ? nativeCalendarScope({ spaceId, userId, sessionId: context.nativeSessionId })
      : undefined,
  );
  separate(
    "deviceWork",
    context.nativeSessionId && !context.desktopDevice ? deviceWorkScope(userId) : undefined,
  );
  // A person can still disconnect a vault after a deployment disables its provider.
  separate("vault", vaultChangesScope(userId));
  separate("preferences", accountPreferencesChangesScope(userId));
}
