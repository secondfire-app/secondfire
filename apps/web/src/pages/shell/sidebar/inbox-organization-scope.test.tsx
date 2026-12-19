// @vitest-environment jsdom
import { inboxFilterPicker, inboxView } from "@rakazo/core";
import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Organization } from "../../../lib/spaces/organizations";

const orgState = vi.hoisted(() => ({
  organizations: [] as Organization[],
  activeOrganizationId: null as string | null,
  switchOrganization: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
}));

vi.mock("../../../lib/spaces/organizations", () => ({
  useOrganizations: () => ({
    organizations: orgState.organizations,
    activeOrganizationId: orgState.activeOrganizationId,
  }),
  switchOrganization: (...args: unknown[]) => orgState.switchOrganization(...args),
}));

import { useInboxScope, useWebInboxFilter } from "./inbox-organization-scope";

const personalOrg: Organization = {
  id: "org-personal",
  name: "Personal",
  defaultSpaceId: "space-p1",
  spaceIds: ["space-p1", "space-p2"],
  role: "owner",
  canManage: true,
  memberCount: 1,
};

const workOrg: Organization = {
  id: "org-work",
  name: "Work",
  defaultSpaceId: "space-w1",
  spaceIds: ["space-w1", "space-w2"],
  role: "owner",
  canManage: true,
  memberCount: 1,
};

const unifiedSpaces = [
  {
    id: "space-p1",
    name: "Personal",
    inboxOrganization: { id: personalOrg.id, name: personalOrg.name },
    inHomeOrganization: true,
  },
  {
    id: "space-p2",
    name: "Private",
    inboxOrganization: { id: personalOrg.id, name: personalOrg.name },
    inHomeOrganization: true,
  },
  {
    id: "space-w1",
    name: "Work",
    inboxOrganization: { id: workOrg.id, name: workOrg.name },
    inHomeOrganization: false,
  },
  {
    id: "space-w2",
    name: "Projects",
    inboxOrganization: { id: workOrg.id, name: workOrg.name },
    inHomeOrganization: false,
  },
];

describe("useWebInboxFilter", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    orgState.organizations = [personalOrg, workOrg];
    orgState.activeOrganizationId = personalOrg.id;
    orgState.switchOrganization.mockReset();
    orgState.switchOrganization.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the sidebar filter and left organization menu aligned in both directions", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const openSpaceChat = vi.fn();

    function Harness() {
      const [activeSpaceId, setActiveSpaceId] = useState("space-p1");
      const scope = useInboxScope();
      const openSpaceChatRef = useRef(openSpaceChat);
      const { filter, setFilter } = useWebInboxFilter(
        unifiedSpaces,
        activeSpaceId,
        scope,
        "user-1",
        openSpaceChatRef,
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
              orgState.activeOrganizationId = workOrg.id;
              setActiveSpaceId("space-w1");
            }}
          >
            Menu Work
          </button>
          <button
            type="button"
            data-testid="menu-switch-personal"
            onClick={() => {
              orgState.activeOrganizationId = personalOrg.id;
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

      // Initial state follows the active organization (Personal), never All organizations.
      expect(byTestId("picker-label").textContent).toBe("Personal");
      expect(byTestId("visible-spaces").textContent).toBe("space-p1,space-p2");

      // Selecting "All organizations" shows both organizations without switching the active org.
      await act(async () => byTestId("select-all").click());
      expect(byTestId("picker-label").textContent).toBe("All organizations");
      expect(byTestId("visible-spaces").textContent).toBe("space-p1,space-p2,space-w1,space-w2");
      expect(orgState.switchOrganization).not.toHaveBeenCalled();

      // Path 1: Switching organization from the left menu updates the filter and shows only Work.
      await act(async () => byTestId("menu-switch-work").click());
      expect(byTestId("picker-label").textContent).toBe("Work");
      expect(byTestId("visible-spaces").textContent).toBe("space-w1,space-w2");

      // Path 2: Choosing Personal from the select box filters immediately and switches the org menu.
      await act(async () => byTestId("select-personal").click());
      expect(byTestId("picker-label").textContent).toBe("Personal");
      expect(byTestId("visible-spaces").textContent).toBe("space-p1,space-p2");
      expect(orgState.switchOrganization).toHaveBeenCalledWith(
        "user-1",
        personalOrg,
        openSpaceChat,
      );

      // Once the active space settles on Personal and the user later switches back to Work via menu,
      // no stale manual choice pulls the filter back to Personal.
      await act(async () => byTestId("menu-switch-personal").click());
      expect(byTestId("picker-label").textContent).toBe("Personal");
      await act(async () => byTestId("menu-switch-work").click());
      expect(byTestId("picker-label").textContent).toBe("Work");
      expect(byTestId("visible-spaces").textContent).toBe("space-w1,space-w2");

      // If switching organization fails, the filter rolls back to the active organization.
      orgState.switchOrganization.mockResolvedValueOnce(false);
      await act(async () => byTestId("select-personal").click());
      expect(byTestId("picker-label").textContent).toBe("Work");
      expect(byTestId("visible-spaces").textContent).toBe("space-w1,space-w2");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
