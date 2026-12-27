import { secondfireMobileReturns } from "@rakazo/contracts";
import { isSecondfirePilot } from "@rakazo/core";
import { DESKTOP_SCHEME, LEGACY_DESKTOP_SCHEME } from "@rakazo/core/desktop-scheme";

export function secondfireSsoReturns(): URL[] {
  if (!isSecondfirePilot()) return [];
  return [
    ...secondfireMobileReturns.sso.map((url) => new URL(url)),
    new URL(`${DESKTOP_SCHEME}://sso`),
    // compat-shim(after v0.40.0): keep accepting the previous desktop SSO scheme while 0.40.0 installs remain.
    new URL(`${LEGACY_DESKTOP_SCHEME}://sso`),
  ];
}
