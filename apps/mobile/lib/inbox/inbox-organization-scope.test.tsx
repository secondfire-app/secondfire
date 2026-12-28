// @vitest-environment jsdom
import type { OrganizationList } from "@secondfire/contracts";
import { inboxFilterPicker, inboxView } from "@secondfire/core";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  selectedSpaceId: "space-p1" as string | null,
  organizations: undefined as OrganizationList | undefined,
  switchOrganization: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
}));

vi.mock("../api/api", () => ({
  selectedSpaceId: () => state.selectedSpaceId,
}));

vi.mock("../spaces/organizations", () => ({
  useOrganizations: () => ({ data: state.organizations }),
  activeOrganization: (list: OrganizationList | undefined) =>
    list?.organizations.find((org) =>
      state.selectedSpaceId
        ? org.spaceIds.includes(state.selectedSpaceId)
        : org.id === list.activeOrganizationId,
    ),
  switchOrganization: (...args: unknown[]) => state.switchOrganization(...args),
}));

import { useInboxScope, useScopedInbox } from "./inbox-organization-scope";

const personalOrg = {
  id: "org-personal",
  name: "Personal",
  defaultSpaceId: "space-p1",
  spaceIds: ["space-p1", "space-p2"],
  role: "owner" as const,
  canManage: true,
  memberCount: 1,
};

const workOrg = {
  id: "org-work",
  name: "Work",
  defaultSpaceId: "space-w1",
  spaceIds: ["space-w1", "space-w2"],
  role: "owner" as const,
  canManage: true,
  memberCount: 1,
};

const unifiedSpaces = [
  { id: "space-p1", name: "Personal", inboxOrganization: { id: personalOrg.id, name: "Personal" } },
  { id: "space-p2", name: "Private", inboxOrganization: { id: personalOrg.id, name: "Personal" } },
  { id: "space-w1", name: "Work", inboxOrganization: { id: workOrg.id, name: "Work" } },
  { id: "space-w2", name: "Projects", inboxOrganization: { id: workOrg.id, name: "Work" } },
];

describe("useScopedInbox", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    state.selectedSpaceId = "space-p1";
    state.organizations = {
      activeOrganizationId: personalOrg.id,
      organizations: [personalOrg, workOrg],
    };
    state.switchOrganization.mockReset();
    state.switchOrganization.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the mobile inbox filter and organization menu aligned in both directions", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onSwitchFailed = vi.fn();

    function Harness() {
      const [activeSpaceId, setActiveSpaceId] = useState("space-p1");
      const scope = useInboxScope();
      const [filter, setFilter] = useScopedInbox(
        unifiedSpaces,
        activeSpaceId,
        scope,
        true,
        onSwitchFailed,
      );
      const inbox = inboxView(unifiedSpaces, filter);
      const picker = inboxFilterPicker(inbox, "All organizations");
      return (
        <div>
          <div data-testid="picker-label">{picker.current.label}</div>
          <div data-testid="visible-spaces">{inbox.spaces.map((s) => s.id).join(",")}</div>
          <button
            type="button"
            data-testid="menu-switch-work"
            onClick={() => {
              state.selectedSpaceId = "space-w1";
              setActiveSpaceId("space-w1");
            }}
          >
            Menu Work
          </button>
          <button
            type="button"
            data-testid="menu-switch-personal"
            onClick={() => {
              state.selectedSpaceId = "space-p1";
              setActiveSpaceId("space-p1");
            }}
          >
            Menu Personal
          </button>
          <button type="button" data-testid="select-all" onClick={() => setFilter(null)}>
            All
          </button>
          <button type="button" data-testid="select-work" onClick={() => setFilter(workOrg.id)}>
            Select Work
          </button>
          <button
            type="button"
            data-testid="select-personal"
            onClick={() => setFilter(personalOrg.id)}
          >
            Select Personal
          </button>
        </div>
      );
    }

    const byTestId = (id: string) =>
      container.querySelector(`[data-testid="${id}"]`) as HTMLElement;

    try {
      await act(async () => root.render(<Harness />));

      // Initial state follows the active organization (Personal).
      expect(byTestId("picker-label").textContent).toBe("Personal");
      expect(byTestId("visible-spaces").textContent).toBe("space-p1,space-p2");

      // Choosing "All organizations" shows all Spaces without switching organization.
      await act(async () => byTestId("select-all").click());
      expect(byTestId("picker-label").textContent).toBe("All organizations");
      expect(byTestId("visible-spaces").textContent).toBe("space-p1,space-p2,space-w1,space-w2");
      expect(state.switchOrganization).not.toHaveBeenCalled();

      // Path 1: Switching organization from the menu updates the filter to Work.
      await act(async () => byTestId("menu-switch-work").click());
      expect(byTestId("picker-label").textContent).toBe("Work");
      expect(byTestId("visible-spaces").textContent).toBe("space-w1,space-w2");

      // Path 2: Choosing Personal from the filter menu filters immediately and switches organization.
      await act(async () => byTestId("select-personal").click());
      expect(byTestId("picker-label").textContent).toBe("Personal");
      expect(byTestId("visible-spaces").textContent).toBe("space-p1,space-p2");
      expect(state.switchOrganization).toHaveBeenCalledWith(personalOrg, [personalOrg, workOrg]);

      // Returning to Work later via menu follows Work without any stale manual override.
      await act(async () => byTestId("menu-switch-personal").click());
      expect(byTestId("picker-label").textContent).toBe("Personal");
      await act(async () => byTestId("menu-switch-work").click());
      expect(byTestId("picker-label").textContent).toBe("Work");
      expect(byTestId("visible-spaces").textContent).toBe("space-w1,space-w2");

      // If switching organization fails, the filter rolls back to the active organization and alerts.
      state.switchOrganization.mockResolvedValueOnce(false);
      await act(async () => byTestId("select-personal").click());
      expect(byTestId("picker-label").textContent).toBe("Work");
      expect(byTestId("visible-spaces").textContent).toBe("space-w1,space-w2");
      expect(onSwitchFailed).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
