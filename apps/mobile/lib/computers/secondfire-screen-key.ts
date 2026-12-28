import { currentApiBase } from "../api/api";
import { embeddableScreenUrl, isProxiedScreenPage } from "./computer";

/** The name the web server knows it by (`SCREEN_KEY_HEADER`). */
const KEY_HEADER = "x-secondfire-screen-key";
/** More than one link of a screen can be in use while a newer one arrives. */
const KEPT = 8;

/**
 * The key of each link to a screen, by the very address this app opens it at, so it goes to no other one. It stays in
 * memory: it is in no address, state or log.
 */
const keys = new Map<string, string>();

/**
 * Secondfire's own address, as this app was told it: the one it signs in at, encrypted. A server that names any other one
 * for its screen gets no key shown there.
 */
function mayShow(uri: string) {
  const { protocol, origin } = new URL(currentApiBase());
  return protocol === "https:" && new URL(uri).origin === origin;
}

/** Takes the key out of what the server answered. What goes on knows only the address. */
export function keepScreenKey({ url, key }: { url: string | null; key?: string }) {
  const opened = key ? embeddableScreenUrl(url, currentApiBase()) : null;
  if (key && opened && isProxiedScreenPage(opened) && mayShow(opened)) {
    keys.delete(opened);
    keys.set(opened, key);
    for (const old of [...keys.keys()].slice(0, -KEPT)) keys.delete(old);
  }
  return { url };
}

/**
 * The window of a screen, one after the other. Each gets its key as it is made, and keeps it for as long as it is there,
 * also when newer links pushed that key out of memory. `window`: which one it is.
 * On Android it gets none: the system may send a window on before the app can say no, so there the page says that
 * Pilot's screen is not available yet.
 */
export function createScreenWindow(os: string) {
  let made: { window: string; uri: string; key?: string } | undefined;
  let shown: string | undefined;
  const at = (window: string, uri: string) => {
    if (made?.window !== window || made.uri !== uri)
      made = { window, uri, key: os === "ios" ? keys.get(uri) : undefined };
    return made;
  };
  return {
    source(window: string, uri: string) {
      const { key } = at(window, uri);
      return key ? { uri, headers: { [KEY_HEADER]: key } } : { uri };
    },
    /** A phone may show the key again wherever it is sent on to, so a window with a key goes nowhere but to its page. */
    mayOpen: (to: string) => !made?.key || new URL(to).href === new URL(made.uri).href,
    /**
     * Whether this window loads its page again by itself. Only the first load carries the key for sure, so that one
     * counts as a screen that dropped, and gets a new window.
     */
    again(window: string, uri: string) {
      const same = shown === window;
      shown = window;
      return same && Boolean(at(window, uri).key);
    },
  };
}
