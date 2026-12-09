export const PRACTICE_PAGE_PATH = "/app/x/koala-chats";

const workspacePageIds = [
  "koala-aspetto",
  "koala-models",
  "koala-permissions",
  "koala-projects",
  "koala-chats",
  "koala-teams",
];
const pageIds = ["guida", "koala-news", ...workspacePageIds];
export const isPilotPage = (id: string | undefined) => id !== undefined && pageIds.includes(id);
export const isLocalNavLink = (id: string | undefined) =>
  isPilotPage(id) || id === "koala-memoria" || id === "koala-officina";

export const isWorkspaceNavLink = (id: string) =>
  workspacePageIds.includes(id) || id === "koala-memoria";

export function navLinkPath(id: string, spaceId: string | undefined) {
  const path = `/app/x/${id}`;
  return spaceId && isWorkspaceNavLink(id)
    ? `${path}?${new URLSearchParams({ spazio: spaceId })}`
    : path;
}
