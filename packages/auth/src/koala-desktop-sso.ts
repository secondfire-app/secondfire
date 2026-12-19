import { isSecondfirePilot } from "@rakazo/core";
import { KOALA_DESKTOP_SCHEME } from "@rakazo/core/koala-desktop-scheme";

export function koalaDesktopSsoReturn(): URL | undefined {
  if (isSecondfirePilot()) return new URL(`${KOALA_DESKTOP_SCHEME}://sso`);
}
