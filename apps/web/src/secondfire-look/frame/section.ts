import { isHomeAddress } from "../look-address";

/** One of the app's sections, or a menu page by the name in its address. */
type SectionId = string;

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
  if (isHomeAddress(pathname, params)) {
    if (params.has("automations")) return "automations";
    if (params.has("computers")) return "computer";
    if (params.has("calls")) return "phone";
    return "home";
  }
  const page = PAGES.find(([path]) => pathname === path || pathname.startsWith(`${path}/`));
  if (page) return page[1];
  return LINK_PAGE.exec(pathname)?.[1] ?? "chat";
}

/** Whether the chats themselves are on screen, which bring their own dialogs and shortcuts. */
export function showsChats(pathname: string, params: URLSearchParams): boolean {
  // A team app's conversation is a page of its own.
  return sectionAt(pathname, params) === "chat" && !pathname.startsWith("/app/c/");
}

export const MAX_SECTIONS = 8;
const FIRST_DAY = ["home", "chat", "automations", "mail"];
const FEW = [...FIRST_DAY, "calendar", "files"];
const MANY = [...FEW, "computer", "phone"];
const MOBILE = ["home", "chat"];
export type BarPreferences = {
  stage?: 4 | 6 | 8;
  chosen?: SectionId[];
  symbols?: boolean;
};

/** Keep the product order even if someone pinned the pages in a different order. */
export function arrangeSections(
  available: readonly SectionId[],
  current: SectionId,
  count: number | undefined,
  saved: BarPreferences = {},
  bottom = false,
) {
  const stage = Math.max(saved.stage ?? 4, count && count >= 3 ? 8 : count === 2 ? 6 : 4);
  const automatic = stage === 8 ? MANY : stage === 6 ? FEW : FIRST_DAY;
  const chosen = saved.chosen ?? automatic;
  const fixed = available
    .filter((id) => id === "home" || chosen.includes(id))
    .slice(0, MAX_SECTIONS);
  const visible = bottom ? MOBILE : fixed;
  // A page opened from More gets a temporary place, even when all eight places are taken.
  const bar = available.filter((id) => visible.includes(id) || id === current);
  return { bar, more: available.filter((id) => !bar.includes(id)), fixed };
}

export function changePin(fixed: string[], id: string) {
  if (id === "home") return fixed;
  if (fixed.includes(id)) return fixed.filter((item) => item !== id);
  return fixed.length < MAX_SECTIONS ? [...fixed, id] : fixed;
}
