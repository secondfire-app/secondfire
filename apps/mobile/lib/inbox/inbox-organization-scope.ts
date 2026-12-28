import type { InboxFilterChoice, InboxScopeSpace } from "@secondfire/core";
import {
  FOLLOW_ACTIVE_ORGANIZATION,
  manualInboxOrganizationChoice,
  resolveInboxOrganizationFilter,
  shouldResetInboxOrganizationChoice,
} from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
import { useCallback, useEffect, useMemo, useState } from "react";
import { selectedSpaceId } from "../api/api";
import { activeOrganization, switchOrganization, useOrganizations } from "../spaces/organizations";

/** Persists the organization filter choice across inbox remounts for the current account. */
export function useInboxScope() {
  const [choice, setChoice] = useState<InboxFilterChoice>(FOLLOW_ACTIVE_ORGANIZATION);
  return { choice, setChoice };
}

/**
 * Keeps the mobile inbox filter and organization switcher aligned in both directions:
 * - Switching organization or Space from the menu updates the filter to that organization.
 * - Choosing an organization from the filter menu filters immediately and switches the active
 *   organization so the organization menu follows.
 */
export function useScopedInbox(
  spaces: readonly InboxScopeSpace[],
  activeSpaceId: string | null | undefined,
  scope: ReturnType<typeof useInboxScope>,
  enabled = true,
  onSwitchFailed?: () => void,
) {
  const { data: organizationList } = useOrganizations(enabled);
  const effectiveSpaceId = activeSpaceId ?? selectedSpaceId();
  const activeOrgId = activeOrganization(organizationList)?.id ?? null;
  const { choice, setChoice } = scope;
  const filter = useMemo(
    () => resolveInboxOrganizationFilter(spaces, effectiveSpaceId, choice, activeOrgId),
    [spaces, effectiveSpaceId, choice, activeOrgId],
  );
  useEffect(() => {
    if (shouldResetInboxOrganizationChoice(spaces, effectiveSpaceId, choice)) {
      setChoice(FOLLOW_ACTIVE_ORGANIZATION);
    }
  }, [choice, effectiveSpaceId, setChoice, spaces]);

  const setFilter = useCallback(
    (organizationId: string | null) => {
      if (organizationId && organizationId === activeOrgId) {
        setChoice(FOLLOW_ACTIVE_ORGANIZATION);
        return;
      }
      const next = manualInboxOrganizationChoice(organizationId, effectiveSpaceId);
      setChoice(next);
      if (!organizationId || !organizationList) return;
      const target = organizationList.organizations.find((org) => org.id === organizationId);
      if (!target) return;
      void bestEffort(
        "switch organization from inbox filter",
        switchOrganization(target, organizationList.organizations),
      ).then((switched) => {
        if (!switched) {
          setChoice((current) => (current === next ? FOLLOW_ACTIVE_ORGANIZATION : current));
          onSwitchFailed?.();
        }
      });
    },
    [activeOrgId, effectiveSpaceId, onSwitchFailed, organizationList, setChoice],
  );

  return [filter, setFilter] as const;
}
