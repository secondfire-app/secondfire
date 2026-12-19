import { describe, expect, it } from "vitest";
import { inboxView } from "./inbox.js";
import {
  activeInboxOrganizationId,
  FOLLOW_ACTIVE_ORGANIZATION,
  manualInboxOrganizationChoice,
  resolveInboxOrganizationFilter,
  shouldResetInboxOrganizationChoice,
} from "./inbox-scope.js";

const personal = { id: "org-personal", name: "Personal" };
const work = { id: "org-work", name: "Work" };

const multiOrgSpaces = [
  { id: "space-p1", name: "Personal", inboxOrganization: personal, inHomeOrganization: true },
  { id: "space-p2", name: "Private", inboxOrganization: personal, inHomeOrganization: true },
  { id: "space-w1", name: "Work", inboxOrganization: work, inHomeOrganization: false },
  { id: "space-w2", name: "Projects", inboxOrganization: work, inHomeOrganization: false },
  { id: "space-guest", name: "Shared" },
];

describe("inbox organization scope", () => {
  it("follows the active Space's organization by default so only its Spaces are shown", () => {
    const personalView = inboxView(
      multiOrgSpaces,
      resolveInboxOrganizationFilter(multiOrgSpaces, "space-p1", FOLLOW_ACTIVE_ORGANIZATION),
    );
    expect(personalView.selected?.value).toBe(personal.id);
    expect(personalView.spaces.map((space) => space.id)).toEqual(["space-p1", "space-p2"]);

    const workView = inboxView(
      multiOrgSpaces,
      resolveInboxOrganizationFilter(multiOrgSpaces, "space-w2", FOLLOW_ACTIVE_ORGANIZATION),
    );
    expect(workView.selected?.value).toBe(work.id);
    expect(workView.spaces.map((space) => space.id)).toEqual(["space-w1", "space-w2"]);
  });

  it("keeps a manual All organizations choice on the same Space and follows again after switching Space", () => {
    const manualAll = manualInboxOrganizationChoice(null, "space-p1");
    const allView = inboxView(
      multiOrgSpaces,
      resolveInboxOrganizationFilter(multiOrgSpaces, "space-p1", manualAll),
    );
    expect(allView.selected).toBeUndefined();
    expect(allView.spaces.map((space) => space.id)).toEqual([
      "space-p1",
      "space-p2",
      "space-w1",
      "space-w2",
      "space-guest",
    ]);
    expect(shouldResetInboxOrganizationChoice(multiOrgSpaces, "space-p1", manualAll)).toBe(false);

    // Selecting another Space or organization immediately follows that choice.
    const switchedToWork = inboxView(
      multiOrgSpaces,
      resolveInboxOrganizationFilter(multiOrgSpaces, "space-w1", manualAll),
    );
    expect(switchedToWork.selected?.value).toBe(work.id);
    expect(switchedToWork.spaces.map((space) => space.id)).toEqual(["space-w1", "space-w2"]);
    expect(shouldResetInboxOrganizationChoice(multiOrgSpaces, "space-w1", manualAll)).toBe(true);

    // Selecting another Space in the same organization also restores that organization's scope.
    const switchedToSecondPersonal = inboxView(
      multiOrgSpaces,
      resolveInboxOrganizationFilter(multiOrgSpaces, "space-p2", manualAll),
    );
    expect(switchedToSecondPersonal.selected?.value).toBe(personal.id);
    expect(shouldResetInboxOrganizationChoice(multiOrgSpaces, "space-p2", manualAll)).toBe(true);
  });

  it("resets a manual organization choice when that organization disappears", () => {
    const third = { id: "org-third", name: "Third" };
    const remaining = [
      ...multiOrgSpaces.slice(0, 2),
      { id: "space-t1", name: "Third", inboxOrganization: third, inHomeOrganization: false },
    ];
    const manualWork = manualInboxOrganizationChoice(work.id, "space-p1");
    expect(resolveInboxOrganizationFilter(remaining, "space-p1", manualWork)).toBe(personal.id);
    expect(shouldResetInboxOrganizationChoice(remaining, "space-p1", manualWork)).toBe(true);
  });

  it("falls back to home or active organization when viewing a guest Space", () => {
    expect(activeInboxOrganizationId(multiOrgSpaces, "space-guest")).toBe(personal.id);
    const withoutHomeFlag = multiOrgSpaces.map(({ inHomeOrganization: _, ...space }) => space);
    expect(activeInboxOrganizationId(withoutHomeFlag, "space-guest", work.id)).toBe(work.id);
    expect(
      resolveInboxOrganizationFilter(
        withoutHomeFlag,
        "space-guest",
        FOLLOW_ACTIVE_ORGANIZATION,
        work.id,
      ),
    ).toBe(work.id);
  });

  it("returns null when unified inbox is off or only one organization is present", () => {
    const singleOrg = [
      { id: "space-p1", name: "Personal", inboxOrganization: personal },
      { id: "space-p2", name: "Private", inboxOrganization: personal },
    ];
    expect(activeInboxOrganizationId(singleOrg, "space-p1", personal.id)).toBeNull();
    expect(
      resolveInboxOrganizationFilter(
        singleOrg,
        "space-p1",
        FOLLOW_ACTIVE_ORGANIZATION,
        personal.id,
      ),
    ).toBeNull();

    const unifiedOff = [{ id: "space-p1", name: "Personal" }];
    expect(activeInboxOrganizationId(unifiedOff, "space-p1", personal.id)).toBeNull();
  });
});
