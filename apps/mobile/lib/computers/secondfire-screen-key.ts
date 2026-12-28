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
function isOurs(uri: string) {
  const { protocol, origin } = new URL(currentApiBase());
  return protocol === "https:" && new URL(uri).origin === origin;
}

/** Takes the key out of what the server answered. What goes on knows only the address. */
export function keepScreenKey({ url, key }: { url: string | null; key?: string }) {
  const opened = key ? embeddableScreenUrl(url, currentApiBase()) : null;
  if (key && opened && isProxiedScreenPage(opened) && isOurs(opened)) {
    keys.delete(opened);
    keys.set(opened, key);
    for (const old of [...keys.keys()].slice(0, -KEPT)) keys.delete(old);
  }
  return { url };
}

/** What the window opens. A window made anew shows the key again. */
export function screenSource(uri: string) {
  const key = keys.get(uri);
  return key ? { uri, headers: { [KEY_HEADER]: key } } : { uri };
}

/**
 * Whether the window that shows `uri` may go to `to`. A phone may show the key again wherever it is sent on to, so a
 * window with a key goes nowhere but to its page.
 */
export const screenMayOpen = (uri: string, to: string) =>
  !keys.has(uri) || new URL(to).href === new URL(uri).href;

/**
 * One window's loads of its page. Only the first carries the key for sure: a window that loads its page again by itself
 * may leave it out, on iOS and on Android. So that one counts as a screen that dropped, and gets a new window.
 */
export function createScreenLoads() {
  let shown: string | undefined;
  return {
    /** Whether the window that shows `uri` loads it again by itself. `window`: which window it is. */
    again(window: string, uri: string) {
      const same = shown === window;
      shown = window;
      return same && keys.has(uri);
    },
  };
}
