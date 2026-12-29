import { isHomeAddress } from "../look-address";

/** One of the app's sections, or a menu page by the name in its address. */
export type SectionId = string;

const PAGES: readonly (readonly [path: string, section: SectionId])[] = [
  // The card page is what Home's «Needs you» opens, so it stays inside Home.
  ["/app/dashboard", "home"],
  ["/app/mail", "mail"],
  ["/app/calendar", "calendar"],
  ["/app/collections", "collections"],
  ["/app/board", "collections"],
  ["/app/artifacts", "files"],
];
const LINK_PAGE = /^\/app\/x\/([^/]+)/;

/** The section of the bar a page belongs to. */
export function sectionAt(pathname: string, params: URLSearchParams): SectionId {
  if (isHomeAddress(pathname, params)) return "home";
  const page = PAGES.find(([path]) => pathname === path || pathname.startsWith(`${path}/`));
  if (page) return page[1];
  return LINK_PAGE.exec(pathname)?.[1] ?? "chat";
}

/** Whether the chats themselves are on screen, which bring their own dialogs and shortcuts. */
export function showsChats(pathname: string, params: URLSearchParams): boolean {
  // A team app's conversation is a page of its own.
  return sectionAt(pathname, params) === "chat" && !pathname.startsWith("/app/c/");
}

/** Up to this many bots the bar keeps to the first sections, and it grows with the company. */
const FEW_BOTS = 2;
const FIRST_SECTIONS = ["mail", "calendar", "files"];
const COMPANY_SECTIONS = [...FIRST_SECTIONS, "collections", "secondfire-memoria"];

/**
 * What the bar shows and what waits under «More». The open section is always in the bar, even
 * when it came from there.
 */
export function arrangeSections(
  available: readonly SectionId[],
  current: SectionId,
  botCount: number | undefined,
  bottom = false,
): { bar: SectionId[]; more: SectionId[] } {
  const few = botCount !== undefined && botCount <= FEW_BOTS;
  const shown = bottom ? [] : few ? FIRST_SECTIONS : COMPANY_SECTIONS;
  const bar = COMPANY_SECTIONS.filter((id) => available.includes(id) && shown.includes(id));
  if (available.includes(current) && !bar.includes(current)) bar.push(current);
  return { bar, more: available.filter((id) => !bar.includes(id)) };
}
