import type { Space } from "@rakazo/contracts";
import { inboxView } from "./inbox.js";

export type InboxScopeSpace = Pick<Space, "id" | "name" | "inboxOrganization"> & {
  inHomeOrganization?: boolean;
};

export type InboxFilterChoice =
  | { kind: "follow" }
  | { kind: "manual"; organizationId: string | null; spaceId: string | null };

export const FOLLOW_ACTIVE_ORGANIZATION: InboxFilterChoice = { kind: "follow" };

/**
 * Returns the organization that owns the active Space when the unified inbox spans multiple
 * organizations, falling back to the home or active organization when the active Space is a guest
 * Space. Returns null when fewer than two organizations are present in the inbox.
 */
export function activeInboxOrganizationId<T extends InboxScopeSpace>(
  spaces: readonly T[],
  activeSpaceId: string | null | undefined,
  fallbackOrganizationId?: string | null,
): string | null {
  const organizationIds = new Set<string>();
  for (const space of spaces) {
    if (space.inboxOrganization?.id) organizationIds.add(space.inboxOrganization.id);
  }
  if (organizationIds.size < 2) return null;
  if (activeSpaceId) {
    const active = spaces.find((space) => space.id === activeSpaceId);
    if (active?.inboxOrganization?.id) return active.inboxOrganization.id;
  }
  const home = spaces.find((space) => space.inHomeOrganization && space.inboxOrganization?.id);
  if (home?.inboxOrganization?.id) return home.inboxOrganization.id;
  if (fallbackOrganizationId && organizationIds.has(fallbackOrganizationId)) {
    return fallbackOrganizationId;
  }
  return null;
}

/**
 * Resolves the effective organization filter for the inbox sidebar:
 * - Follows the active Space's organization by default so each Space/organization shows only its
 *   own bots and Spaces even with Unified Inbox enabled.
 * - Keeps a manual choice (such as "All organizations") while the user stays on the same Space,
 *   and switches back to following once the user selects another Space or organization.
 */
export function resolveInboxOrganizationFilter<T extends InboxScopeSpace>(
  spaces: readonly T[],
  activeSpaceId: string | null | undefined,
  choice: InboxFilterChoice,
  fallbackOrganizationId?: string | null,
): string | null {
  const activeOrgId = activeInboxOrganizationId(spaces, activeSpaceId, fallbackOrganizationId);
  if (!activeOrgId) return null;
  if (choice.kind === "manual" && choice.spaceId === (activeSpaceId ?? null)) {
    return choice.organizationId;
  }
  return activeOrgId;
}

export function manualInboxOrganizationChoice(
  organizationId: string | null,
  activeSpaceId: string | null | undefined,
): InboxFilterChoice {
  return {
    kind: "manual",
    organizationId,
    spaceId: activeSpaceId ?? null,
  };
}

export function shouldResetInboxOrganizationChoice<T extends InboxScopeSpace>(
  spaces: readonly T[],
  activeSpaceId: string | null | undefined,
  choice: InboxFilterChoice,
): boolean {
  if (choice.kind !== "manual") return false;
  if (activeSpaceId && choice.spaceId !== activeSpaceId) return true;
  if (
    choice.organizationId !== null &&
    spaces.length > 0 &&
    !spaces.some((space) => space.inboxOrganization?.id === choice.organizationId)
  ) {
    return true;
  }
  return false;
}

export function scopedInboxView<T extends InboxScopeSpace>(
  spaces: T[],
  activeSpaceId: string | null | undefined,
  choice: InboxFilterChoice,
  fallbackOrganizationId?: string | null,
) {
  return inboxView(
    spaces,
    resolveInboxOrganizationFilter(spaces, activeSpaceId, choice, fallbackOrganizationId),
  );
}
