import { isSecondfirePilot } from "@rakazo/core";
import { DESKTOP_SCHEME } from "@rakazo/core/desktop-scheme";

export function secondfireDesktopSsoReturn(): URL | undefined {
  if (isSecondfirePilot()) return new URL(`${DESKTOP_SCHEME}://sso`);
}
