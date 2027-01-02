import { useSearchParams } from "react-router-dom";
import { shellOverlaySearch } from "../pages/shell/shell-overlay-url";
import { newLookShown } from "./look-shown";

/** Opens a chat without naming one: the shell picks the first in the list. */
export const ANY_CHAT_PATH = "/app?chat";

/**
 * Home answers the app's bare address, with or without settings or another panel open over it.
 * Anything else in the address (a message, a plan, an app to connect) names something the chats
 * must open.
 */
export function isHomeAddress(pathname: string, params: URLSearchParams): boolean {
  if (pathname !== "/app") return false;
  const panel = new URLSearchParams(shellOverlaySearch(params));
  return (
    !params.has("plans") &&
    [...params.keys()].every(
      (key) =>
        key === "requests" ||
        key === "automations" ||
        key === "computers" ||
        key === "calls" ||
        panel.has(key),
    )
  );
}

/** The card page, open on one card. Home and the frame come here to read and decide. */
export const cardPath = (cardId: string) => `/app/dashboard?card=${encodeURIComponent(cardId)}`;

/** The card the address asks for. */
export function useAskedCard(): string | null {
  const [params] = useSearchParams();
  return newLookShown() ? params.get("card") : null;
}

/** Whether the page being loaded opens Home, before the router and the session exist. */
export function startsAtHome({ pathname, search }: Location = window.location): boolean {
  if (!newLookShown()) return false;
  // The bare origin goes on to the app for someone who is signed in.
  return (pathname === "/" && !search) || isHomeAddress(pathname, new URLSearchParams(search));
}
