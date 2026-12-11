import { KOALA_DESKTOP_SCHEME } from "@rakazo/core/koala-desktop-scheme";

export function koalaDesktopSsoReturn(): URL | undefined {
  if (process.env.KOALA_PILOT === "1") return new URL(`${KOALA_DESKTOP_SCHEME}://sso`);
}
