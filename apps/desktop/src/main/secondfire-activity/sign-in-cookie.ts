import type { Cookie, Session } from "electron";

/** Tells when the cookie that says who is signed in to a host is set again or removed. */
export function onSignInChange(
  { cookies }: Pick<Session, "cookies">,
  host: () => string | undefined,
  changed: () => void,
) {
  const heard = (_event: unknown, cookie: Cookie) => {
    if (!/^(?:__Secure-)?better-auth\.session_token$/.test(cookie.name)) return;
    const domain = cookie.domain?.replace(/^\./, "");
    const hostname = host();
    if (domain && domain !== hostname && !hostname?.endsWith(`.${domain}`)) return;
    changed();
  };
  cookies.on("changed", heard);
  return () => {
    cookies.removeListener("changed", heard);
  };
}
