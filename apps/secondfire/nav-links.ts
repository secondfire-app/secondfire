// compat-shim(after v0.40.0): page addresses were the nav link id, which keeps its old name
// because the installed apps compare on it. Old addresses move to the new ones.
const OLD_PAGE = "koala-";
const NEW_PAGE = "secondfire-";
const PAGES = "/app/x/";

/** The address segment of a nav link page. */
export const navLinkSegment = (id: string) =>
  id.startsWith(OLD_PAGE) ? NEW_PAGE + id.slice(OLD_PAGE.length) : id;

/** The nav link an address segment shows. */
export const navLinkId = (segment: string) =>
  segment.startsWith(NEW_PAGE) ? OLD_PAGE + segment.slice(NEW_PAGE.length) : segment;

/** The new address of a page under its old name; undefined for any other path. */
export function renamedPagePath(pathname: string) {
  const old = PAGES + OLD_PAGE;
  return pathname.startsWith(old) ? PAGES + NEW_PAGE + pathname.slice(old.length) : undefined;
}

export const PRACTICE_PAGE_PATH = `${PAGES}${NEW_PAGE}chats`;
// compat-shim(after v0.40.0): invite links still carry the old address, the only one the
// installed iPhone app (1.0.33) accepts when an invite is pasted; browsers move it on.
export const PRACTICE_INVITE_PATH = `${PAGES}${OLD_PAGE}chats`;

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
  const path = PAGES + navLinkSegment(id);
  return spaceId && isWorkspaceNavLink(id)
    ? `${path}?${new URLSearchParams({ spazio: spaceId })}`
    : path;
}
