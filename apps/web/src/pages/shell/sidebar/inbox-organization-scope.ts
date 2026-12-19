import type { InboxFilterChoice, InboxScopeSpace } from "@rakazo/core";
import {
  FOLLOW_ACTIVE_ORGANIZATION,
  manualInboxOrganizationChoice,
  resolveInboxOrganizationFilter,
  shouldResetInboxOrganizationChoice,
} from "@rakazo/core";
import type { RefObject } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { switchOrganization, useOrganizations } from "../../../lib/spaces/organizations";

/** Persists the organization filter choice across Space remounts inside the shell. */
export function useInboxOrganizationScope() {
  const [choice, setChoice] = useState<InboxFilterChoice>(FOLLOW_ACTIVE_ORGANIZATION);
  return { choice, setChoice };
}

/**
 * Keeps the sidebar's organization filter aligned with the active Space/organization:
 * - Switching organization or Space from the sidebar/rail updates the filter to that organization.
 * - Choosing an organization in the filter select box filters the sidebar and switches the active
 *   organization so the left menu follows.
 */
export function useWebScopedInboxFilter({
  spaces,
  activeSpaceId,
  scope,
  userId,
  openSpaceChat,
}: {
  spaces: readonly InboxScopeSpace[];
  activeSpaceId: string | null | undefined;
  scope: ReturnType<typeof useInboxOrganizationScope>;
  userId: string | undefined;
  openSpaceChat: RefObject<(spaceId: string, path: string) => void>;
}) {
  const { organizations, activeOrganizationId } = useOrganizations();
  const { choice, setChoice } = scope;
  const filter = useMemo(
    () => resolveInboxOrganizationFilter(spaces, activeSpaceId, choice, activeOrganizationId),
    [spaces, activeSpaceId, choice, activeOrganizationId],
  );
  useEffect(() => {
    if (shouldResetInboxOrganizationChoice(spaces, activeSpaceId, choice)) {
      setChoice(FOLLOW_ACTIVE_ORGANIZATION);
    }
  }, [activeSpaceId, choice, setChoice, spaces]);

  const setFilter = useCallback(
    (organizationId: string | null) => {
      if (organizationId && organizationId === activeOrganizationId) {
        setChoice(FOLLOW_ACTIVE_ORGANIZATION);
        return;
      }
      setChoice(manualInboxOrganizationChoice(organizationId, activeSpaceId));
      if (!organizationId) return;
      const target = organizations.find((org) => org.id === organizationId);
      if (target) {
        void switchOrganization(userId ?? null, target, openSpaceChat.current);
      }
    },
    [activeOrganizationId, activeSpaceId, openSpaceChat, organizations, setChoice, userId],
  );

  return { filter, setFilter };
}
