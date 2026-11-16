/** Valid inputs keep the upstream exhaustive authentication test covering this fork's RPCs. */
export const KOALA_ACCESS_PROTECTED_CALLS = [
  ["koalaAccess/me"],
  ["koalaAccess/company"],
  ["koalaAccess/agent", { botId: "missing" }],
  ["koalaAccess/team", { teamId: "missing" }],
  ["koalaAccess/teamSave", { name: "Invented team" }],
  ["koalaAccess/teamRemove", { teamId: "missing" }],
  ["koalaAccess/teamLeader", { teamId: "missing", userId: null }],
  ["koalaAccess/teamMember", { teamId: "missing", userId: "missing", present: true }],
  ["koalaAccess/removalPreview", { teamId: "missing", userId: "missing" }],
  ["koalaAccess/personRole", { userId: "missing", role: "member" }],
  [
    "koalaAccess/boundarySave",
    {
      name: "Invented boundaries",
      boundaries: {
        mode: "respond",
        email: false,
        files: false,
        computer: false,
        instructions: false,
        memory: false,
        activity: false,
      },
    },
  ],
  ["koalaAccess/boundaryRemove", { id: "missing" }],
  ["koalaAccess/grantSet", { botId: "missing", recipient: "everyone", level: "hidden" }],
  ["koalaAccess/grantRemove", { id: "missing", botId: "missing" }],
  ["koalaAccess/privacySet", { policy: "nobody" }],
  ["koalaAccess/notices"],
  ["koalaAccess/noticeRead", { noticeId: "missing" }],
] as const;
