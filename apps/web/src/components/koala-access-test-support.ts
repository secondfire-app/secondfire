import type { KoalaAccessAgent, KoalaAccessCompany } from "@rakazo/contracts";

/** Existing profile tests explicitly represent a one-person company owned by the viewer. */
export const koalaOwnerCompany: KoalaAccessCompany = {
  me: {
    role: "owner",
    shared: false,
    ledTeamIds: [],
    canManageAgents: true,
    canManageTeams: true,
    canAppointCompanyAdmins: true,
    canManagePrivacy: true,
  },
  people: [],
  teams: [],
  boundaries: [],
  privacy: { policy: "nobody", history: [] },
};
export const koalaOwnerAgent: KoalaAccessAgent = {
  canManage: true,
  grants: [],
  access: {
    level: "full",
    reason: "owner",
    sources: [],
    boundaries: {
      mode: "act",
      email: true,
      files: true,
      computer: true,
      instructions: true,
      memory: true,
      activity: true,
    },
  },
};
